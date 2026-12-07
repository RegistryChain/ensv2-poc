// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Pausable} from "@openzeppelin/contracts/utils/Pausable.sol";
import {
    UniverseRegistrar,
    IUniverseSubregistry,
    IIdentityRegistry
} from "../src/UniverseRegistrar.sol";
import {
    PermissionedRegistry
} from "../vendor/ens-contracts-v2/src/registry/PermissionedRegistry.sol";
import {
    RegistryRolesLib
} from "../vendor/ens-contracts-v2/src/registry/libraries/RegistryRolesLib.sol";
import {ILabelStore} from "../vendor/ens-contracts-v2/src/utils/interfaces/ILabelStore.sol";
import {
    IEnhancedAccessControl
} from "../vendor/ens-contracts-v2/src/access-control/interfaces/IEnhancedAccessControl.sol";

contract MockUSDC is ERC20 {
    constructor() ERC20("USD Coin", "USDC") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

contract MockIdentityRegistry is IIdentityRegistry {
    mapping(uint256 => address) public owners;

    function setOwner(uint256 agentId, address owner) external {
        owners[agentId] = owner;
    }

    function ownerOf(uint256 agentId) external view returns (address) {
        address o = owners[agentId];
        require(o != address(0), "ERC721NonexistentToken");
        return o;
    }
}

contract MockLabelStore is ILabelStore {
    mapping(uint256 => string) labels;

    function setLabel(string calldata label) external {
        labels[uint256(keccak256(bytes(label)))] = label;
        emit Label(keccak256(bytes(label)), label);
    }

    function getLabel(uint256 anyId) external view returns (string memory) {
        return labels[anyId];
    }
}

contract UniverseRegistrarTest is Test {
    UniverseRegistrar registrar;
    PermissionedRegistry registry;
    MockUSDC usdc;
    MockIdentityRegistry agents;

    uint256 signerKey = 0xA11CE;
    address signer;
    address safe = makeAddr("rcSafe");
    address nameAdmin = makeAddr("universeEthOwner");
    address resolver = makeAddr("entityResolver");
    address alice = makeAddr("alice");
    address bob = makeAddr("bob");

    string constant LABEL = "acme-ops";
    uint256 constant AGENT = 42;
    uint256 constant PRICE = 8_000_000;
    uint256 constant BASE_CHAIN = 8453;
    uint64 constant T0 = 1_800_000_000;

    uint256 nextNonce = 1;

    event Claimed(
        bytes32 indexed labelhash,
        string label,
        address indexed owner,
        uint256 indexed agentId,
        uint256 agentChainId,
        uint64 expires,
        uint256 paid
    );

    function setUp() public {
        vm.warp(T0);
        signer = vm.addr(signerKey);
        usdc = new MockUSDC();
        agents = new MockIdentityRegistry();
        uint256 adminRoles = RegistryRolesLib.ROLE_REGISTRAR | RegistryRolesLib.ROLE_REGISTRAR_ADMIN
            | RegistryRolesLib.ROLE_RENEW | RegistryRolesLib.ROLE_RENEW_ADMIN;
        registry = new PermissionedRegistry(new MockLabelStore(), nameAdmin, adminRoles);
        registrar = new UniverseRegistrar(
            safe,
            safe,
            IERC20(address(usdc)),
            IUniverseSubregistry(address(registry)),
            agents,
            resolver,
            PRICE,
            _addrs(signer)
        );
        // Dependency 1 of EID-807: the universe.eth owner grants the registrar its two root roles.
        vm.prank(nameAdmin);
        registry.grantRootRoles(
            RegistryRolesLib.ROLE_REGISTRAR | RegistryRolesLib.ROLE_RENEW, address(registrar)
        );

        agents.setOwner(AGENT, alice);
        _fund(alice);
        _fund(bob);
    }

    // ------------------------------------------------------------ helpers

    function _addrs(address x) internal pure returns (address[] memory a) {
        a = new address[](1);
        a[0] = x;
    }

    function _fund(address who) internal {
        usdc.mint(who, 1_000e6);
        vm.prank(who);
        usdc.approve(address(registrar), type(uint256).max);
    }

    function _att(
        string memory label,
        address claimer,
        uint256 agentId,
        uint256 chainId,
        uint256 key
    ) internal returns (UniverseRegistrar.Attestation memory att) {
        att = UniverseRegistrar.Attestation({
            agentId: agentId,
            agentChainId: chainId,
            claimer: claimer,
            nonce: nextNonce++,
            deadline: uint64(block.timestamp + 1 hours),
            signature: ""
        });
        att.signature = _sign(key, label, att);
    }

    function _att(address claimer) internal returns (UniverseRegistrar.Attestation memory) {
        return _att(LABEL, claimer, AGENT, block.chainid, signerKey);
    }

    function _sign(uint256 key, string memory label, UniverseRegistrar.Attestation memory att)
        internal
        view
        returns (bytes memory)
    {
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(key, registrar.claimDigest(label, att));
        return abi.encodePacked(r, s, v);
    }

    function _claim(address who, uint64 duration) internal returns (uint64) {
        UniverseRegistrar.Attestation memory att = _att(who);
        vm.prank(who);
        return registrar.claim(LABEL, duration, att);
    }

    function _renew(address who, uint64 duration) internal returns (uint64) {
        UniverseRegistrar.Attestation memory att = _att(who);
        vm.prank(who);
        return registrar.renew(LABEL, duration, att);
    }

    function _id() internal pure returns (uint256) {
        return uint256(keccak256(bytes(LABEL)));
    }

    // ------------------------------------------------------------ constructor

    function test_constructor_ownerAndBeneficiaryAreTheSafe() public view {
        assertEq(registrar.owner(), safe);
        assertEq(registrar.beneficiary(), safe);
        assertEq(address(registrar.paymentToken()), address(usdc));
        assertEq(address(registrar.registry()), address(registry));
        assertEq(registrar.defaultResolver(), resolver);
        assertEq(registrar.pricePerYear(), PRICE);
        assertTrue(registrar.signers(signer));
    }

    function test_constructor_rejectsZeroAddresses() public {
        vm.expectRevert(UniverseRegistrar.ZeroAddress.selector);
        new UniverseRegistrar(
            safe,
            address(0),
            IERC20(address(usdc)),
            IUniverseSubregistry(address(registry)),
            agents,
            resolver,
            PRICE,
            _addrs(signer)
        );
    }

    // ------------------------------------------------------------ claim

    function test_claim_mintsToCallerWithExpiryResolverAndRoles() public {
        uint64 expires = _claim(alice, 365 days);

        assertEq(expires, T0 + 365 days);
        assertEq(registry.getOwner(_id()), alice);
        assertEq(registry.getExpiry(_id()), T0 + 365 days);
        assertEq(registry.getResolver(LABEL), resolver);
        assertEq(address(registry.getSubregistry(LABEL)), address(0));
        assertEq(registrar.lastHolder(keccak256(bytes(LABEL))), alice);
        // holder: set-resolver and set-subregistry plus their admin roles; no renew
        assertTrue(registry.hasRoles(_id(), registrar.HOLDER_ROLES(), alice));
        assertEq(registry.roles(_id(), alice), registrar.HOLDER_ROLES());
        // the holder can point the name at their own resolver
        vm.prank(alice);
        registry.setResolver(_id(), bob);
        assertEq(registry.getResolver(LABEL), bob);
        // but cannot renew around the registrar
        vm.prank(alice);
        vm.expectRevert();
        registry.renew(_id(), T0 + 2 * 365 days);
    }

    function test_claim_emitsClaimed() public {
        UniverseRegistrar.Attestation memory att = _att(alice);
        vm.expectEmit(address(registrar));
        emit Claimed(
            keccak256(bytes(LABEL)), LABEL, alice, AGENT, block.chainid, T0 + 365 days, PRICE
        );
        vm.prank(alice);
        registrar.claim(LABEL, 365 days, att);
    }

    function test_claim_paysBeneficiaryAndHoldsNothing() public {
        uint256 before = usdc.balanceOf(alice);
        _claim(alice, 365 days);
        assertEq(usdc.balanceOf(safe), PRICE);
        assertEq(usdc.balanceOf(alice), before - PRICE);
        assertEq(usdc.balanceOf(address(registrar)), 0);
    }

    function test_claim_revertsWrongCaller() public {
        UniverseRegistrar.Attestation memory att = _att(alice);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(UniverseRegistrar.WrongClaimer.selector, alice));
        registrar.claim(LABEL, 365 days, att);
    }

    function test_claim_revertsTamperedClaimer() public {
        // a valid attestation for alice with the claimer field swapped no longer recovers to the signer
        UniverseRegistrar.Attestation memory att = _att(alice);
        att.claimer = bob;
        vm.prank(bob);
        vm.expectRevert();
        registrar.claim(LABEL, 365 days, att);
        assertEq(registry.getOwner(_id()), address(0));
    }

    function test_claim_revertsExpiredDeadline() public {
        UniverseRegistrar.Attestation memory att = _att(alice);
        vm.warp(att.deadline + 1);
        vm.prank(alice);
        vm.expectRevert(
            abi.encodeWithSelector(UniverseRegistrar.AttestationExpired.selector, att.deadline)
        );
        registrar.claim(LABEL, 365 days, att);
    }

    function test_claim_revertsUnknownSigner() public {
        uint256 rogue = 0xBAD;
        UniverseRegistrar.Attestation memory att = _att(LABEL, alice, AGENT, block.chainid, rogue);
        vm.prank(alice);
        vm.expectRevert(
            abi.encodeWithSelector(UniverseRegistrar.UnknownSigner.selector, vm.addr(rogue))
        );
        registrar.claim(LABEL, 365 days, att);
    }

    function test_claim_revertsRemovedSigner() public {
        vm.prank(safe);
        registrar.setSigner(signer, false);
        UniverseRegistrar.Attestation memory att = _att(alice);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(UniverseRegistrar.UnknownSigner.selector, signer));
        registrar.claim(LABEL, 365 days, att);
    }

    function test_claim_revertsReusedNonce() public {
        UniverseRegistrar.Attestation memory att = _att(alice);
        vm.prank(alice);
        registrar.claim(LABEL, 365 days, att);
        assertTrue(registrar.usedNonces(att.nonce));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(UniverseRegistrar.NonceUsed.selector, att.nonce));
        registrar.renew(LABEL, 365 days, att);
    }

    function test_claim_revertsSignatureForAnotherLabel() public {
        UniverseRegistrar.Attestation memory att =
            _att("other-name", alice, AGENT, block.chainid, signerKey);
        vm.prank(alice);
        vm.expectRevert(); // recovers to some other address
        registrar.claim(LABEL, 365 days, att);
    }

    function test_claim_revertsSameChainAgentNotOwnedByCaller() public {
        agents.setOwner(AGENT, bob);
        UniverseRegistrar.Attestation memory att = _att(alice);
        vm.prank(alice);
        vm.expectRevert(
            abi.encodeWithSelector(UniverseRegistrar.NotAgentOwner.selector, AGENT, bob)
        );
        registrar.claim(LABEL, 365 days, att);
    }

    function test_claim_otherChainAgentRestsOnAttestation() public {
        // agent 7 does not exist in this chain's identity registry; the attestation alone is enough
        UniverseRegistrar.Attestation memory att = _att(LABEL, bob, 7, BASE_CHAIN, signerKey);
        vm.prank(bob);
        registrar.claim(LABEL, 365 days, att);
        assertEq(registry.getOwner(_id()), bob);
    }

    function test_claim_revertsLiveName() public {
        _claim(alice, 365 days);
        UniverseRegistrar.Attestation memory att = _att(alice);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(UniverseRegistrar.NameNotAvailable.selector, LABEL));
        registrar.claim(LABEL, 365 days, att);
    }

    function test_claim_revertsWithoutRegistrarRole() public {
        vm.prank(nameAdmin);
        registry.revokeRootRoles(RegistryRolesLib.ROLE_REGISTRAR, address(registrar));
        UniverseRegistrar.Attestation memory att = _att(alice);
        vm.prank(alice);
        vm.expectRevert(
            abi.encodeWithSelector(
                IEnhancedAccessControl.EACUnauthorizedAccountRoles.selector,
                0,
                RegistryRolesLib.ROLE_REGISTRAR,
                address(registrar)
            )
        );
        registrar.claim(LABEL, 365 days, att);
    }

    // ------------------------------------------------------------ price

    function test_price_oneYearIsEightUsdc() public view {
        assertEq(registrar.price(365 days), 8_000_000);
        assertEq(registrar.price(3650 days), 80_000_000);
    }

    function test_price_28DaysProRated() public {
        assertEq(registrar.price(28 days), 613_698); // 8e6 * 28 / 365, rounded down
        _claim(alice, 28 days);
        assertEq(usdc.balanceOf(safe), 613_698);
        assertEq(registry.getExpiry(_id()), T0 + 28 days);
    }

    function test_claim_revertsDurationOutOfRange() public {
        UniverseRegistrar.Attestation memory att = _att(alice);
        vm.startPrank(alice);
        vm.expectRevert(
            abi.encodeWithSelector(UniverseRegistrar.InvalidDuration.selector, 28 days - 1)
        );
        registrar.claim(LABEL, 28 days - 1, att);
        vm.expectRevert(
            abi.encodeWithSelector(UniverseRegistrar.InvalidDuration.selector, 365 days + 1)
        );
        registrar.claim(LABEL, 365 days + 1, att);
        vm.stopPrank();
    }

    function test_claim_revertsWithoutAllowance() public {
        address carol = makeAddr("carol");
        agents.setOwner(AGENT, carol);
        UniverseRegistrar.Attestation memory att = _att(carol);
        vm.prank(carol);
        vm.expectRevert();
        registrar.claim(LABEL, 365 days, att);
        assertEq(registry.getOwner(_id()), address(0));
    }

    // ------------------------------------------------------------ renew

    function test_renew_extendsAndPays() public {
        _claim(alice, 28 days);
        uint64 expires = _renew(alice, 28 days);
        assertEq(expires, T0 + 56 days);
        assertEq(registry.getExpiry(_id()), T0 + 56 days);
        assertEq(registry.getOwner(_id()), alice);
        assertEq(usdc.balanceOf(safe), 2 * registrar.price(28 days));
        assertEq(usdc.balanceOf(address(registrar)), 0);
    }

    function test_renew_rechecksAgentOwnership() public {
        _claim(alice, 365 days);
        agents.setOwner(AGENT, bob); // agent sold
        UniverseRegistrar.Attestation memory att = _att(alice);
        vm.prank(alice);
        vm.expectRevert(
            abi.encodeWithSelector(UniverseRegistrar.NotAgentOwner.selector, AGENT, bob)
        );
        registrar.renew(LABEL, 365 days, att);
    }

    function test_renew_onlyHolder() public {
        _claim(alice, 365 days);
        agents.setOwner(AGENT, bob); // the new agent owner cannot extend alice's term
        UniverseRegistrar.Attestation memory att = _att(bob);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(UniverseRegistrar.NotHolder.selector, LABEL, alice));
        registrar.renew(LABEL, 365 days, att);
    }

    function test_renew_revertsUnregistered() public {
        UniverseRegistrar.Attestation memory att = _att(alice);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(UniverseRegistrar.NotRenewable.selector, LABEL));
        registrar.renew(LABEL, 365 days, att);
    }

    function test_renew_cappedOneYearAhead() public {
        _claim(alice, 365 days);
        UniverseRegistrar.Attestation memory att = _att(alice);
        vm.prank(alice);
        vm.expectRevert(
            abi.encodeWithSelector(
                UniverseRegistrar.ExpiryTooFar.selector, T0 + 365 days + 28 days, T0 + 365 days
            )
        );
        registrar.renew(LABEL, 28 days, att);
        // at expiry there is room for a year
        vm.warp(T0 + 365 days);
        _renew(alice, 365 days);
        assertEq(registry.getExpiry(_id()), T0 + 2 * 365 days);
    }

    // ------------------------------------------------------------ holder rights

    function test_holder_cannotExtendOnRegistry() public {
        _claim(alice, 365 days);
        vm.prank(alice);
        vm.expectRevert();
        registry.renew(_id(), T0 + 3650 days);
        assertEq(registry.getExpiry(_id()), T0 + 365 days);
    }

    function test_holder_transfersAndNewHolderRenews() public {
        _claim(alice, 28 days);
        uint256 tokenId = registry.getTokenId(_id());
        vm.prank(alice);
        registry.safeTransferFrom(alice, bob, tokenId, 1, "");
        assertEq(registry.getOwner(_id()), bob);
        assertEq(registrar.lastHolder(keccak256(bytes(LABEL))), bob);
        assertEq(registry.roles(_id(), bob), registrar.HOLDER_ROLES());
        assertEq(registry.roles(_id(), alice), 0);
        // bob renews once he owns the agent too; alice no longer can
        agents.setOwner(AGENT, bob);
        _renew(bob, 28 days);
        assertEq(registry.getExpiry(_id()), T0 + 56 days);
    }

    // ------------------------------------------------------------ grace

    function test_grace_onlyLastHolderMayClaim() public {
        _claim(alice, 365 days);
        agents.setOwner(AGENT, bob);
        vm.warp(T0 + 365 days + 1 days); // expired, in grace
        assertEq(registry.getOwner(_id()), address(0));
        UniverseRegistrar.Attestation memory att = _att(bob);
        vm.prank(bob);
        vm.expectRevert(
            abi.encodeWithSelector(UniverseRegistrar.InGracePeriod.selector, LABEL, alice)
        );
        registrar.claim(LABEL, 365 days, att);
    }

    function test_grace_lastHolderMayRenew() public {
        _claim(alice, 365 days);
        vm.warp(T0 + 365 days + 27 days);
        assertEq(registry.getOwner(_id()), address(0));
        _renew(alice, 365 days);
        assertEq(registry.getExpiry(_id()), T0 + 2 * 365 days); // from the old expiry, not from now
        assertEq(registry.getOwner(_id()), alice);
        assertEq(registry.getResolver(LABEL), resolver);
    }

    function test_grace_lastHolderMayReclaim() public {
        _claim(alice, 365 days);
        vm.warp(T0 + 365 days + 10 days);
        _claim(alice, 365 days);
        assertEq(registry.getOwner(_id()), alice);
        assertEq(registry.getExpiry(_id()), T0 + 365 days + 10 days + 365 days);
    }

    function test_grace_afterGraceNewAgentOwnerMayClaim() public {
        _claim(alice, 365 days);
        agents.setOwner(AGENT, bob);
        vm.warp(T0 + 365 days + 28 days); // grace over
        // alice can no longer renew
        UniverseRegistrar.Attestation memory late = _att(LABEL, alice, 99, BASE_CHAIN, signerKey);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(UniverseRegistrar.NotRenewable.selector, LABEL));
        registrar.renew(LABEL, 365 days, late);
        // bob, the new agent owner, claims
        _claim(bob, 365 days);
        assertEq(registry.getOwner(_id()), bob);
        assertEq(registrar.lastHolder(keccak256(bytes(LABEL))), bob);
        assertEq(registry.roles(_id(), alice), 0); // fresh permission scope
        assertEq(registry.roles(_id(), bob), registrar.HOLDER_ROLES());
    }

    // ------------------------------------------------------------ labels

    function test_label_valid() public view {
        assertTrue(registrar.validLabel("abcde"));
        assertTrue(registrar.validLabel("acme-ops"));
        assertTrue(registrar.validLabel("minara-ai-6888"));
        assertTrue(registrar.validLabel("0x123"));
        assertTrue(registrar.validLabel(_repeat("a", 63)));
    }

    function test_label_invalid() public view {
        assertFalse(registrar.validLabel("abcd")); // too short
        assertFalse(registrar.validLabel(_repeat("a", 64))); // too long
        assertFalse(registrar.validLabel("-abcde"));
        assertFalse(registrar.validLabel("abcde-"));
        assertFalse(registrar.validLabel("Abcde"));
        assertFalse(registrar.validLabel("ab_cde"));
        assertFalse(registrar.validLabel("abc.de"));
        assertFalse(registrar.validLabel("abc de"));
        assertFalse(registrar.validLabel(unicode"abcdé"));
        assertFalse(registrar.validLabel(""));
    }

    function test_claim_revertsInvalidLabel() public {
        UniverseRegistrar.Attestation memory att =
            _att("Acme-Ops", alice, AGENT, block.chainid, signerKey);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(UniverseRegistrar.InvalidLabel.selector, "Acme-Ops"));
        registrar.claim("Acme-Ops", 365 days, att);
    }

    function _repeat(string memory s, uint256 n) internal pure returns (string memory out) {
        for (uint256 i = 0; i < n; i++) {
            out = string.concat(out, s);
        }
    }

    // ------------------------------------------------------------ pause

    function test_pause_blocksClaimAndRenew() public {
        _claim(alice, 28 days);
        vm.prank(safe);
        registrar.pause();

        UniverseRegistrar.Attestation memory att = _att(alice);
        vm.startPrank(alice);
        vm.expectRevert(Pausable.EnforcedPause.selector);
        registrar.renew(LABEL, 365 days, att);
        vm.expectRevert(Pausable.EnforcedPause.selector);
        registrar.claim("other-name", 365 days, att);
        vm.stopPrank();

        vm.prank(safe);
        registrar.unpause();
        vm.prank(alice);
        registrar.renew(LABEL, 28 days, att);
    }

    // ------------------------------------------------------------ admin

    function test_setters_rejectNonOwner() public {
        bytes memory err =
            abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice);
        vm.startPrank(alice);
        vm.expectRevert(err);
        registrar.setPricePerYear(1);
        vm.expectRevert(err);
        registrar.setBeneficiary(alice);
        vm.expectRevert(err);
        registrar.setSigner(alice, true);
        vm.expectRevert(err);
        registrar.setDefaultResolver(alice);
        vm.expectRevert(err);
        registrar.setIdentityRegistry(IIdentityRegistry(alice));
        vm.expectRevert(err);
        registrar.pause();
        vm.expectRevert(err);
        registrar.unpause();
        vm.expectRevert(err);
        registrar.transferOwnership(alice);
        vm.stopPrank();
    }

    function test_setters_ownerUpdates() public {
        address newBeneficiary = makeAddr("newBeneficiary");
        address newResolver = makeAddr("newResolver");
        address newIdentity = makeAddr("newIdentity");
        vm.startPrank(safe);
        vm.expectEmit(address(registrar));
        emit UniverseRegistrar.PricePerYearChanged(5_000_000);
        registrar.setPricePerYear(5_000_000);
        vm.expectEmit(address(registrar));
        emit UniverseRegistrar.BeneficiaryChanged(newBeneficiary);
        registrar.setBeneficiary(newBeneficiary);
        vm.expectEmit(address(registrar));
        emit UniverseRegistrar.SignerChanged(bob, true);
        registrar.setSigner(bob, true);
        vm.expectEmit(address(registrar));
        emit UniverseRegistrar.DefaultResolverChanged(newResolver);
        registrar.setDefaultResolver(newResolver);
        vm.expectEmit(address(registrar));
        emit UniverseRegistrar.IdentityRegistryChanged(newIdentity);
        registrar.setIdentityRegistry(IIdentityRegistry(newIdentity));
        vm.expectRevert(UniverseRegistrar.ZeroAddress.selector);
        registrar.setBeneficiary(address(0));
        vm.expectRevert(UniverseRegistrar.ZeroAddress.selector);
        registrar.setIdentityRegistry(IIdentityRegistry(address(0)));
        vm.stopPrank();

        assertEq(registrar.price(365 days), 5_000_000);
        assertEq(registrar.beneficiary(), newBeneficiary);
        assertTrue(registrar.signers(bob));
        assertEq(registrar.defaultResolver(), newResolver);
        assertEq(address(registrar.identityRegistry()), newIdentity);
    }

    function test_setBeneficiary_redirectsPayments() public {
        address newBeneficiary = makeAddr("newBeneficiary");
        vm.prank(safe);
        registrar.setBeneficiary(newBeneficiary);
        _claim(alice, 365 days);
        assertEq(usdc.balanceOf(newBeneficiary), PRICE);
        assertEq(usdc.balanceOf(safe), 0);
    }

    // ------------------------------------------------------------ EIP-712

    /// @dev The gateway's `POST /claim/attest` output (test/vectors/claim.json, `pnpm vector:claim`) claims a name
    ///      on a registrar deployed at the vector's address: the two sides agree on the EIP-712 layout byte for byte.
    function test_sharedVector_gatewayAttestationClaims() public {
        string memory json =
            vm.readFile(string.concat(vm.projectRoot(), "/../test/vectors/claim.json"));
        address at = vm.parseJsonAddress(json, ".registrar");
        address vecSigner = vm.parseJsonAddress(json, ".signer");
        string memory label = vm.parseJsonString(json, ".label");
        UniverseRegistrar.Attestation memory att = UniverseRegistrar.Attestation({
            agentId: vm.parseJsonUint(json, ".agentId"),
            agentChainId: vm.parseJsonUint(json, ".agentChainId"),
            claimer: vm.parseJsonAddress(json, ".claimer"),
            nonce: vm.parseJsonUint(json, ".nonce"),
            deadline: uint64(vm.parseJsonUint(json, ".deadline")),
            signature: vm.parseJsonBytes(json, ".signature")
        });
        assertEq(vm.addr(vm.parseJsonUint(json, ".privateKey")), vecSigner);
        assertEq(att.agentChainId, block.chainid);

        deployCodeTo(
            "UniverseRegistrar.sol:UniverseRegistrar",
            abi.encode(
                safe,
                safe,
                address(usdc),
                address(registry),
                address(agents),
                resolver,
                PRICE,
                _addrs(vecSigner)
            ),
            at
        );
        vm.prank(nameAdmin);
        registry.grantRootRoles(RegistryRolesLib.ROLE_REGISTRAR | RegistryRolesLib.ROLE_RENEW, at);
        agents.setOwner(att.agentId, att.claimer);
        usdc.mint(att.claimer, PRICE);
        vm.prank(att.claimer);
        usdc.approve(at, PRICE);
        vm.warp(vm.parseJsonUint(json, ".now"));

        vm.prank(att.claimer);
        UniverseRegistrar(at).claim(label, 365 days, att);
        assertEq(registry.getOwner(uint256(keccak256(bytes(label)))), att.claimer);
        assertEq(usdc.balanceOf(safe), PRICE);
    }

    /// @dev Pins the digest layout the gateway's attestation endpoint must reproduce.
    function test_claimDigest_matchesEip712() public view {
        UniverseRegistrar.Attestation memory att = UniverseRegistrar.Attestation({
            agentId: AGENT,
            agentChainId: 1,
            claimer: alice,
            nonce: 7,
            deadline: T0 + 600,
            signature: ""
        });
        bytes32 domain = keccak256(
            abi.encode(
                keccak256(
                    "EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"
                ),
                keccak256("UniverseRegistrar"),
                keccak256("1"),
                block.chainid,
                address(registrar)
            )
        );
        bytes32 structHash = keccak256(
            abi.encode(
                keccak256(
                    "Claim(string label,uint256 agentId,uint256 agentChainId,address claimer,uint256 nonce,uint64 deadline)"
                ),
                keccak256(bytes(LABEL)),
                AGENT,
                uint256(1),
                alice,
                uint256(7),
                uint64(T0 + 600)
            )
        );
        assertEq(
            registrar.claimDigest(LABEL, att),
            keccak256(abi.encodePacked(hex"1901", domain, structHash))
        );
    }
}
