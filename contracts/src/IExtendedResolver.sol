// SPDX-License-Identifier: MIT
// Vendored from ensdomains/offchain-resolver@099b7e9 packages/contracts/contracts/IExtendedResolver.sol
pragma solidity ^0.8.4;

/// ENSIP-10 wildcard resolution. Interface id 0x9061b923.
interface IExtendedResolver {
    function resolve(bytes memory name, bytes memory data) external view returns (bytes memory);
}
