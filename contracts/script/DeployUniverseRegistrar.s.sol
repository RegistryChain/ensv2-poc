// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {
    UniverseRegistrar,
    IUniverseSubregistry,
    IIdentityRegistry
} from "../src/UniverseRegistrar.sol";

/**
 * Deploy UniverseRegistrar on Ethereum mainnet. The RC Safe is owner and beneficiary from the constructor;
 * the deployer key keeps no role. Simulate (no transaction):
 *   UNIVERSE_SUBREGISTRY=0x… ATTESTATION_SIGNER=0x… \
 *   forge script script/DeployUniverseRegistrar.s.sol --rpc-url "$RPC" --sender <deployer>
 * Send: add --broadcast, with the deployer key in DEPLOYER_PRIVATE_KEY (environment only, never a
 * command-line flag). Verify: add --verify with ETHERSCAN_API_KEY in the env.
 * Afterwards the universe.eth subregistry admin grants the registrar ROLE_REGISTRAR | ROLE_RENEW on the
 * root (see docs/registrar.md); this script does not touch the subregistry.
 *
 * Defaults (mainnet), each overridable by the env var of the same name:
 *   RC_SAFE           0x834163C217FF4dAeE028f27cEEb6a7fAB51B02b7  owner and beneficiary
 *   USDC              0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48  Circle USDC
 *   IDENTITY_REGISTRY 0x8004A169FB4a3325136EB29fA0ceB6D2e539a432  ERC-8004 Identity Registry
 *   DEFAULT_RESOLVER  0x2909C90C5B734AD9E0b71a321B6C1912172850a8  EntityResolver
 *   PRICE_PER_YEAR    100000                                        0.10 USDC (hackathon; 8 USDC is 8000000)
 */
contract DeployUniverseRegistrar is Script {
    function run() external returns (UniverseRegistrar registrar) {
        require(block.chainid == 1, "Ethereum mainnet only");
        address safe = vm.envOr("RC_SAFE", 0x834163C217FF4dAeE028f27cEEb6a7fAB51B02b7);
        address usdc = vm.envOr("USDC", 0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48);
        address identity = vm.envOr("IDENTITY_REGISTRY", 0x8004A169FB4a3325136EB29fA0ceB6D2e539a432);
        address resolver = vm.envOr("DEFAULT_RESOLVER", 0x2909C90C5B734AD9E0b71a321B6C1912172850a8);
        uint256 pricePerYear = vm.envOr("PRICE_PER_YEAR", uint256(100_000));
        address subregistry = vm.envAddress("UNIVERSE_SUBREGISTRY");
        address[] memory signers = new address[](1);
        signers[0] = vm.envAddress("ATTESTATION_SIGNER");

        require(safe.code.length > 0, "RC_SAFE has no code");
        require(usdc.code.length > 0, "USDC has no code");
        require(identity.code.length > 0, "IDENTITY_REGISTRY has no code");
        require(subregistry.code.length > 0, "UNIVERSE_SUBREGISTRY has no code");

        uint256 key = vm.envOr("DEPLOYER_PRIVATE_KEY", uint256(0));
        if (key != 0) vm.startBroadcast(key);
        else vm.startBroadcast();
        registrar = new UniverseRegistrar(
            safe,
            safe,
            IERC20(usdc),
            IUniverseSubregistry(subregistry),
            IIdentityRegistry(identity),
            resolver,
            pricePerYear,
            signers
        );
        vm.stopBroadcast();

        require(registrar.owner() == safe && registrar.beneficiary() == safe, "owner/beneficiary");
        console.log("UniverseRegistrar", address(registrar));
        console.log("owner = beneficiary", safe);
        console.log("subregistry", subregistry);
        console.log("signer", signers[0]);
        console.log("defaultResolver", resolver);
        console.log("pricePerYear", pricePerYear);
    }
}
