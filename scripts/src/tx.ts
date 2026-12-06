/**
 * Testnet deploy steps (grant, set) and rollback: prints the exact transaction (chain, from, to, function, args, calldata)
 * and simulates it with eth_call from the sending account. Sends nothing.
 *   RESOLVER_ADDRESS=0x… pnpm --filter @ensv2-poc/scripts tx grant|set|rollback
 * `set` simulates successfully only after `grant` has been mined (the Safe needs ROLE_SET_RESOLVER first).
 */
import { encodeFunctionData, type Address } from "viem";
import { CHAIN_ID, client, env, ETH_REGISTRY, labelhash, NAME_OWNER, PREVIOUS_RESOLVER, RC_SAFE, registryAbi, ROLE_SET_RESOLVER } from "./sepolia.js";

const label = env("POC_LABEL", "uni");
const step = process.argv[2];
const id = BigInt(labelhash(label));

function plan(): { from: Address; functionName: "grantRoles" | "setResolver"; args: readonly unknown[]; effect: string } {
  switch (step) {
    case "grant":
      return {
        from: NAME_OWNER,
        functionName: "grantRoles",
        args: [id, ROLE_SET_RESOLVER, RC_SAFE],
        effect: `RC Safe gains ROLE_SET_RESOLVER (1<<24) on ${label}.eth; nothing else changes`,
      };
    case "set": {
      const resolver = env("RESOLVER_ADDRESS") as Address;
      return { from: RC_SAFE, functionName: "setResolver", args: [id, resolver], effect: `${label}.eth resolves through ${resolver}` };
    }
    case "rollback":
      return {
        from: RC_SAFE,
        functionName: "setResolver",
        args: [id, PREVIOUS_RESOLVER],
        effect: `${label}.eth back on the previous PermissionedResolver ${PREVIOUS_RESOLVER}`,
      };
    default:
      throw new Error("usage: tx grant|set|rollback");
  }
}

const p = plan();
const data = encodeFunctionData({ abi: registryAbi, functionName: p.functionName, args: p.args as never });
let simulation: string;
try {
  await client().call({ account: p.from, to: ETH_REGISTRY, data });
  simulation = "eth_call OK";
} catch (e) {
  simulation = `eth_call REVERTS: ${(e as Error).message.split("\n")[0]}`;
}
console.log(
  JSON.stringify(
    {
      network: "sepolia",
      chainId: CHAIN_ID,
      from: p.from,
      to: ETH_REGISTRY,
      function: p.functionName === "grantRoles" ? "grantRoles(uint256,uint256,address)" : "setResolver(uint256,address)",
      args: p.args.map(String),
      value: "0",
      data,
      effect: p.effect,
      simulation,
    },
    null,
    2,
  ),
);
