// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Script, console} from "forge-std/Script.sol";
import {EntityResolver} from "../src/EntityResolver.sol";

/**
 * EID-802 step 1. Simulate (no transaction):
 *   RESOLVER_OWNER=0x8341…02b7 GATEWAY_URL='https://<app>/{sender}/{data}.json' GATEWAY_SIGNER=0x… \
 *   forge script script/DeployEntityResolver.s.sol --rpc-url "$SEPOLIA_RPC" --sender <deployer>
 * Send (only after approval on EID-799): add --broadcast, with the deployer key in DEPLOYER_PRIVATE_KEY
 * (environment only, never a command-line flag). Verify: add --verify with ETHERSCAN_API_KEY in the env.
 */
contract DeployEntityResolver is Script {
    function run() external returns (EntityResolver resolver) {
        address owner = vm.envAddress("RESOLVER_OWNER");
        string[] memory urls = new string[](1);
        urls[0] = vm.envString("GATEWAY_URL");
        address[] memory signers = new address[](1);
        signers[0] = vm.envAddress("GATEWAY_SIGNER");
        require(block.chainid == 11155111, "Sepolia only");

        uint256 key = vm.envOr("DEPLOYER_PRIVATE_KEY", uint256(0));
        if (key != 0) vm.startBroadcast(key);
        else vm.startBroadcast();
        resolver = new EntityResolver(owner, urls, signers);
        vm.stopBroadcast();

        console.log("EntityResolver", address(resolver));
        console.log("owner", owner);
        console.log("signer", signers[0]);
        console.log("url", urls[0]);
    }
}
