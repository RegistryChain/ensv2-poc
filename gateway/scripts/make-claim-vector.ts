// Regenerates ../test/vectors/claim.json with the gateway's own attestation code: `pnpm --filter @ensv2-poc/gateway vector:claim`.
import { getAddress, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { attest } from "../src/claim.js";
import { MemoryEntityStore } from "../src/store.js";

// Test-only key (Foundry/Anvil default account #2). Never used on any real network role.
const privateKey = "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a" as Hex;
const registrar = "0x00000000000000000000000000000000000ca7e5";
const chainId = 31337; // forge test chain, so the registrar also checks ownerOf on chain
const now = 1_800_000_000;
const claimer = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
// The Claim path: label and claimer only; the gateway finds agent 56870 behind luna-trader.universe.eth in the index.
const { label, attestation } = await attest(
  { label: "luna-trader", claimer },
  {
    signer: { privateKey, registrar: getAddress(registrar), chainId, ttlSeconds: 900 },
    store: new MemoryEntityStore([{ _id: "luna-trader.ai.registry.test", _agentKey: `eip155:${chainId}:56870`, owner: claimer.toLowerCase() }]),
    map: { label: "universe", rootRecord: "", nameSuffixes: ["ai.registry.test"] },
    now,
  },
);
console.log(
  JSON.stringify(
    {
      description:
        "Shared contract <-> gateway claim attestation vector: POST /claim/attest output for UniverseRegistrar.claim. EIP-712 domain UniverseRegistrar/1, chainId, verifyingContract = registrar. Test-only key.",
      privateKey,
      signer: privateKeyToAccount(privateKey).address,
      registrar,
      now,
      label,
      ...attestation,
    },
    null,
    2,
  ),
);
