// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";

/// @notice The parts of the live ENSv2 UserRegistry (implementation 0xC927…e08d) this batch and its
///         fork test use.
interface ILiveRegistry {
    function register(
        string calldata label,
        address owner,
        address registry,
        address resolver,
        uint256 roleBitmap,
        uint64 expiry
    ) external returns (uint256 tokenId);
    function unregister(uint256 anyId) external;
    function renew(uint256 anyId, uint64 newExpiry) external;
    function grantRootRoles(uint256 roleBitmap, address account) external returns (bool);
    function revokeRootRoles(uint256 roleBitmap, address account) external returns (bool);
    function getExpiry(uint256 anyId) external view returns (uint64);
    function getOwner(uint256 anyId) external view returns (address);
    function getTokenId(uint256 anyId) external view returns (uint256);
    function getResolver(string calldata label) external view returns (address);
    function getSubregistry(string calldata label) external view returns (address);
    function roles(uint256 anyId, address account) external view returns (uint256);
    function hasRootRoles(uint256 roleBitmap, address account) external view returns (bool);
    function isEmancipated() external view returns (bool);
    function safeTransferFrom(
        address from,
        address to,
        uint256 id,
        uint256 amount,
        bytes calldata data
    ) external;
}

/**
 * Builds the RC Safe batch that makes the universe.eth registry emancipated (ENS docs: no account holds a
 * root role that can take back or redirect a name), and writes it as a Safe Transaction Builder file.
 * NEW_REGISTRAR may be the address the registrar will get (deployer + nonce) before it is deployed; it
 * reads the claimed names' state live, so build it again right before the Safe signs, and add any name claimed since to LABELS. Read only (no transaction):
 *   NEW_REGISTRAR=0x… forge script script/EmancipateUniverse.s.sol --rpc-url "$RPC"
 * Writes ../docs/safe/universe-emancipate.json. test/EmancipateUniverse.fork.t.sol replays it on a fork.
 *
 * The batch, all from the RC Safe to the universe.eth registry:
 *   1. each claimed name: unregister, then register again to the same holder with the same expiry, resolver
 *      and subregistry, with the new holder roles (admin roles on a name can only be given at registration);
 *   2. take REGISTRAR | RENEW from the old registrar, give them to the new one;
 *   3. the Safe gives up for good: unregister, set resolver, set subregistry (with their admin roles),
 *      can-transfer admin, upgrade (with its admin). It keeps REGISTRAR and RENEW, so expired names come back.
 */
contract EmancipateUniverse is Script {
    address public constant SAFE = 0x834163C217FF4dAeE028f27cEEb6a7fAB51B02b7;
    ILiveRegistry public constant REGISTRY =
        ILiveRegistry(0x4182bF644630131B6142f370427330ea943fe09d);
    address public constant OLD_REGISTRAR = 0x15865E6B47930542f10789Dd86Bb32d4341f8260;

    uint256 internal constant ROLE_REGISTRAR = 1 << 0;
    uint256 internal constant ROLE_UNREGISTER = 1 << 12;
    uint256 internal constant ROLE_RENEW = 1 << 16;
    uint256 internal constant ROLE_SET_SUBREGISTRY = 1 << 20;
    uint256 internal constant ROLE_SET_RESOLVER = 1 << 24;
    uint256 internal constant ROLE_CAN_TRANSFER_ADMIN = (1 << 28) << 128;
    uint256 internal constant ROLE_UPGRADE = 1 << 124;
    uint256 public constant REGISTRAR_ROLES = ROLE_REGISTRAR | ROLE_RENEW;
    /// @dev Same as UniverseRegistrar.HOLDER_ROLES; the fork test checks they match.
    uint256 public constant HOLDER_ROLES = ROLE_SET_SUBREGISTRY | (ROLE_SET_SUBREGISTRY << 128)
        | ROLE_SET_RESOLVER | (ROLE_SET_RESOLVER << 128) | ROLE_CAN_TRANSFER_ADMIN;
    /// @dev RegistryRolesLib.UNEMANCIPATED_ROLE_BITMAP plus UPGRADE and its admin.
    uint256 public constant SAFE_GIVES_UP = ROLE_CAN_TRANSFER_ADMIN | ROLE_UNREGISTER
        | (ROLE_UNREGISTER << 128) | ROLE_SET_SUBREGISTRY | (ROLE_SET_SUBREGISTRY << 128)
        | ROLE_SET_RESOLVER | (ROLE_SET_RESOLVER << 128) | ROLE_UPGRADE | (ROLE_UPGRADE << 128);

    function labels() public pure returns (string[] memory l) {
        l = new string[](3);
        l[0] = "ethglobal";
        l[1] = "entityid";
        l[2] = "speak5-50800";
    }

    function build(address newRegistrar) public view returns (bytes[] memory data) {
        string[] memory l = labels();
        uint256 holderRoles = HOLDER_ROLES;
        data = new bytes[](2 * l.length + 3);
        for (uint256 i = 0; i < l.length; i++) {
            uint256 id = uint256(keccak256(bytes(l[i])));
            address holder = REGISTRY.getOwner(id);
            require(holder != address(0), string.concat(l[i], " is not registered"));
            data[2 * i] = abi.encodeCall(ILiveRegistry.unregister, (id));
            data[2 * i + 1] = abi.encodeCall(
                ILiveRegistry.register,
                (
                    l[i],
                    holder,
                    REGISTRY.getSubregistry(l[i]),
                    REGISTRY.getResolver(l[i]),
                    holderRoles,
                    REGISTRY.getExpiry(id)
                )
            );
        }
        uint256 n = 2 * l.length;
        data[n] = abi.encodeCall(ILiveRegistry.revokeRootRoles, (REGISTRAR_ROLES, OLD_REGISTRAR));
        data[n + 1] = abi.encodeCall(ILiveRegistry.grantRootRoles, (REGISTRAR_ROLES, newRegistrar));
        data[n + 2] = abi.encodeCall(ILiveRegistry.revokeRootRoles, (SAFE_GIVES_UP, SAFE));
    }

    function run() external {
        require(block.chainid == 1, "Ethereum mainnet only");
        bytes[] memory data = build(vm.envAddress("NEW_REGISTRAR"));
        string memory txs;
        for (uint256 i = 0; i < data.length; i++) {
            txs = string.concat(
                txs,
                i == 0 ? "" : ",",
                '{"to":"',
                vm.toString(address(REGISTRY)),
                '","value":"0","data":"',
                vm.toString(data[i]),
                '","contractMethod":null,"contractInputsValues":null}'
            );
        }
        string memory json = string.concat(
            '{"version":"1.0","chainId":"1","createdAt":',
            vm.toString(block.timestamp * 1000),
            ',"meta":{"name":"universe.eth: emancipate the registry","description":"Re-register claimed names with the transfer right, swap the registrar, and give up the Safe roles that can take back a name. See docs/registrar.md."},"transactions":[',
            txs,
            "]}"
        );
        vm.writeFile("../docs/safe/universe-emancipate.json", json);
        console.log("wrote docs/safe/universe-emancipate.json,", data.length, "transactions");
    }
}
