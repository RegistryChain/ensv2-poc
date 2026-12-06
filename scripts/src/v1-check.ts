/**
 * V1 regression check (EID-801 / EID-803 test F): the existing V1 stack (DNSTLDResolver -> DatabaseResolver ->
 * Sepolia V1 gateway) still answers through the Universal Resolver V2. Read-only.
 *   SEPOLIA_RPC=... pnpm --filter @ensv2-poc/scripts v1-check
 */
import { decodeFunctionResult, encodeFunctionData, namehash } from "viem";
import { client, dnsEncode, profileAbi, UNIVERSAL_RESOLVER, universalResolverAbi } from "./sepolia.js";

const NAME = "new-test-venture.testnet.entity.id";
const EXPECT = { name: "new-test Venture", addr: "0x848cE069f1f4F1A8f2A422eb2c849B5DE29Ef5fE" };

const c = client();
const node = namehash(NAME);

async function ur(data: `0x${string}`) {
  const [result, resolver] = await c.readContract({
    address: UNIVERSAL_RESOLVER,
    abi: universalResolverAbi,
    functionName: "resolve",
    args: [dnsEncode(NAME), data],
  });
  return { result, resolver };
}

const t = await ur(encodeFunctionData({ abi: profileAbi, functionName: "text", args: [node, "name"] }));
const text = decodeFunctionResult({ abi: profileAbi, functionName: "text", data: t.result });
const a = await ur(encodeFunctionData({ abi: profileAbi, functionName: "addr", args: [node] }));
const addr = decodeFunctionResult({ abi: profileAbi, functionName: "addr", args: [node], data: a.result });

console.log(JSON.stringify({ name: NAME, resolver: t.resolver, text: { name: text }, addr, raw: { text: t.result, addr: a.result } }, null, 2));
const ok = text === EXPECT.name && addr.toLowerCase() === EXPECT.addr.toLowerCase();
console.log(ok ? "V1 regression: PASS" : `V1 regression: FAIL (expected ${JSON.stringify(EXPECT)})`);
process.exit(ok ? 0 : 1);
