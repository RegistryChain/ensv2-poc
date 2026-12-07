// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {
    UniverseRegistrar,
    IUniverseSubregistry,
    IIdentityRegistry
} from "../src/UniverseRegistrar.sol";
import {EmancipateUniverse, ILiveRegistry} from "../script/EmancipateUniverse.s.sol";

/// @notice Replays the RC Safe batch on a mainnet fork against the live ENSv2 registry code, then checks
///         the promise: holders own and can move their names until expiry, nobody can take them back
///         early, and every name comes back when its term ends. Skipped unless MAINNET_RPC_URL is set.
contract EmancipateUniverseForkTest is Test {
    address constant USDC = 0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48;
    address constant IDENTITY = 0x8004A169FB4a3325136EB29fA0ceB6D2e539a432;
    address constant RESOLVER = 0x2909C90C5B734AD9E0b71a321B6C1912172850a8;

    EmancipateUniverse batch;
    ILiveRegistry registry;
    UniverseRegistrar registrar;
    address safe;
    uint256 signerKey = 0xA11CE;
    uint256 nonce = 1;
    // fresh addresses: the well-known alice/bob test keys are used on mainnet and carry code there
    address alice = makeAddr("universe-fork-alice");
    address bob = makeAddr("universe-fork-bob");

    struct Before {
        address holder;
        uint64 expiry;
        address resolver;
        address subregistry;
    }

    Before[] before;

    function setUp() public {
        string memory rpc = vm.envOr("MAINNET_RPC_URL", string(""));
        if (bytes(rpc).length == 0) vm.skip(true);
        vm.createSelectFork(rpc);
        batch = new EmancipateUniverse();
        registry = batch.REGISTRY();
        safe = batch.SAFE();
        address[] memory signers = new address[](1);
        signers[0] = vm.addr(signerKey);
        registrar = new UniverseRegistrar(
            safe,
            safe,
            IERC20(USDC),
            IUniverseSubregistry(address(registry)),
            IIdentityRegistry(IDENTITY),
            RESOLVER,
            100_000,
            signers
        );
        string[] memory l = batch.labels();
        for (uint256 i = 0; i < l.length; i++) {
            uint256 id = uint256(keccak256(bytes(l[i])));
            before.push(
                Before(
                    registry.getOwner(id),
                    registry.getExpiry(id),
                    registry.getResolver(l[i]),
                    registry.getSubregistry(l[i])
                )
            );
        }
        assertFalse(registry.isEmancipated());

        bytes[] memory data = batch.build(address(registrar));
        for (uint256 i = 0; i < data.length; i++) {
            vm.prank(safe);
            (bool ok, bytes memory ret) = address(registry).call(data[i]);
            if (!ok) {
                assembly {
                    revert(add(ret, 32), mload(ret))
                }
            }
        }
    }

    function _claim(address who, string memory label, uint64 duration) internal {
        UniverseRegistrar.Attestation memory att = UniverseRegistrar.Attestation({
            agentId: 1,
            agentChainId: 8453, // an agent on Base: no on-chain ownerOf check here
            claimer: who,
            nonce: nonce++,
            deadline: uint64(block.timestamp + 1 hours),
            signature: ""
        });
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(signerKey, registrar.claimDigest(label, att));
        att.signature = abi.encodePacked(r, s, v);
        deal(USDC, who, 1e6);
        vm.startPrank(who);
        IERC20(USDC).approve(address(registrar), type(uint256).max);
        registrar.claim(label, duration, att);
        vm.stopPrank();
    }

    function test_registryIsEmancipated() public view {
        assertTrue(registry.isEmancipated());
        assertEq(batch.HOLDER_ROLES(), registrar.HOLDER_ROLES());
        assertFalse(registry.hasRootRoles(batch.REGISTRAR_ROLES(), batch.OLD_REGISTRAR()));
        assertTrue(registry.hasRootRoles(batch.REGISTRAR_ROLES(), address(registrar)));
        // the Safe keeps the right to register and renew, so expired names come back
        assertTrue(registry.hasRootRoles(batch.REGISTRAR_ROLES(), safe));
    }

    function test_claimedNamesKeptAndTransferable() public {
        string[] memory l = batch.labels();
        for (uint256 i = 0; i < l.length; i++) {
            uint256 id = uint256(keccak256(bytes(l[i])));
            assertEq(registry.getOwner(id), before[i].holder, l[i]);
            assertEq(registry.getExpiry(id), before[i].expiry, l[i]);
            assertEq(registry.getResolver(l[i]), before[i].resolver, l[i]);
            assertEq(registry.getSubregistry(l[i]), before[i].subregistry, l[i]);
            assertEq(registry.roles(id, before[i].holder), registrar.HOLDER_ROLES(), l[i]);
        }
        uint256 tokenId = registry.getTokenId(uint256(keccak256("ethglobal")));
        vm.prank(before[0].holder);
        registry.safeTransferFrom(before[0].holder, bob, tokenId, 1, "");
        assertEq(registry.getOwner(tokenId), bob);
        assertEq(registry.roles(tokenId, bob), registrar.HOLDER_ROLES());
    }

    function test_safeCannotTakeBackOrRegainPowers() public {
        uint256 id = uint256(keccak256("entityid"));
        vm.startPrank(safe);
        vm.expectRevert();
        registry.unregister(id);
        vm.expectRevert();
        registry.grantRootRoles(1 << 12, safe); // unregister
        vm.expectRevert();
        registry.grantRootRoles(1 << 124, safe); // upgrade
        vm.expectRevert();
        registry.register(
            "entityid", safe, address(0), RESOLVER, 0, uint64(block.timestamp + 1 days)
        );
        vm.stopPrank();
        assertEq(registry.getOwner(id), before[1].holder);
    }

    function test_newClaimOwnedUntilExpiryThenComesBack() public {
        _claim(alice, "fork-test-name", 28 days);
        uint256 id = uint256(keccak256("fork-test-name"));
        assertEq(registry.getOwner(id), alice);
        assertEq(registry.roles(id, alice), registrar.HOLDER_ROLES());

        vm.prank(alice);
        vm.expectRevert();
        registry.renew(id, uint64(block.timestamp + 3650 days)); // holders cannot extend themselves

        uint256 tokenId = registry.getTokenId(id);
        vm.prank(alice);
        registry.safeTransferFrom(alice, bob, tokenId, 1, "");
        assertEq(registry.getOwner(id), bob);
        assertEq(registrar.lastHolder(keccak256("fork-test-name")), bob);

        vm.warp(block.timestamp + 28 days + registrar.GRACE_PERIOD());
        assertEq(registry.getOwner(id), address(0));
        address carol = makeAddr("universe-fork-carol");
        _claim(carol, "fork-test-name", 28 days);
        assertEq(registry.getOwner(id), carol);
        assertEq(registry.roles(id, bob), 0);
    }

    function test_termCappedAtOneYear() public {
        vm.expectRevert(
            abi.encodeWithSelector(UniverseRegistrar.InvalidDuration.selector, 365 days + 1)
        );
        this.claimFor(alice, "fork-test-long", 365 days + 1);
    }

    function claimFor(address who, string memory label, uint64 duration) external {
        _claim(who, label, duration);
    }
}
