/**
 * Dress rehearsal of EID-802 + EID-803 on a local Anvil fork of Sepolia. Nothing is sent to Sepolia.
 * 1. fork Sepolia, 2. run the V2 gateway locally (in-memory fixture records, throwaway signer key),
 * 3. deploy EntityResolver (owner = RC Safe), 4. impersonate the uni.eth owner: grantRoles(SET_RESOLVER -> Safe),
 * 5. impersonate the Safe: setResolver, 6. run e2e A-F through the real Universal Resolver V2 code,
 * 7. roll back to the previous resolver and check the old answer is back.
 *   pnpm --filter @ensv2-poc/contracts build && pnpm --filter @ensv2-poc/scripts rehearse
 */
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { serve } from "@hono/node-server";
import {
  createTestClient,
  createWalletClient,
  decodeFunctionResult,
  encodeFunctionData,
  http,
  namehash,
  parseEther,
  publicActions,
  type Address,
  type Hex,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { makeApp } from "../../gateway/src/app.js";
import { signerAddress } from "../../gateway/src/signer.js";
import { MemoryEntityStore } from "../../gateway/src/store.js";
import { fixtureDocs } from "../../gateway/test/helpers.js";
import { report, runE2E, type Expect } from "./e2e.js";
import {
  dnsEncode,
  ETH_REGISTRY,
  labelhash,
  NAME_OWNER,
  PREVIOUS_RESOLVER,
  profileAbi,
  RC_SAFE,
  registryAbi,
  ROLE_SET_RESOLVER,
  rpcUrl,
  UNIVERSAL_RESOLVER,
  universalResolverAbi,
} from "./sepolia.js";

const ANVIL_PORT = 8547;
const GATEWAY_PORT = 8788;
const FORK = `http://127.0.0.1:${ANVIL_PORT}`;
const LABEL = "uni";
const map = { label: LABEL, rootRecord: "uniswap.dao.entity.id", nameSuffixes: ["ai.entity.id", "public.entity.id", "dao.entity.id"] };
const ANVIL_KEY_0 = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" as Hex; // Anvil default, local only

const anvil = spawn("anvil", ["--fork-url", rpcUrl(), "--port", String(ANVIL_PORT), "--silent"], { stdio: "inherit" });
const cleanup: (() => void)[] = [() => anvil.kill()];
process.on("exit", () => cleanup.forEach((f) => f()));

const test = createTestClient({ mode: "anvil", chain: sepolia, transport: http(FORK) }).extend(publicActions);
for (let i = 0; ; i++) {
  try {
    await test.getChainId();
    break;
  } catch {
    if (i > 60) throw new Error("anvil did not start");
    await new Promise((r) => setTimeout(r, 500));
  }
}
const step = (s: string) => console.log(`\n== ${s}`);

step("gateway (local, fixture records, throwaway key)");
const gatewayKey = generatePrivateKey();
const server = serve({
  fetch: makeApp({ store: new MemoryEntityStore(fixtureDocs()), map, privateKey: gatewayKey, ttlSeconds: 3600, log: () => {} }).fetch,
  port: GATEWAY_PORT,
});
cleanup.push(() => server.close());
const gatewayUrl = `http://127.0.0.1:${GATEWAY_PORT}/{sender}/{data}.json`;
console.log({ gatewayUrl, signer: signerAddress(gatewayKey) });

step("1. deploy EntityResolver(owner = RC Safe)");
const artifact = JSON.parse(readFileSync(new URL("../../contracts/out/EntityResolver.sol/EntityResolver.json", import.meta.url), "utf8"));
const deployer = createWalletClient({ account: privateKeyToAccount(ANVIL_KEY_0), chain: sepolia, transport: http(FORK) });
const deployHash = await deployer.deployContract({
  abi: artifact.abi,
  bytecode: artifact.bytecode.object as Hex,
  args: [RC_SAFE, [gatewayUrl], [signerAddress(gatewayKey)]],
});
const resolver = (await test.waitForTransactionReceipt({ hash: deployHash })).contractAddress as Address;
console.log({ resolver, deployHash });

async function sendAs(from: Address, data: Hex) {
  await test.impersonateAccount({ address: from });
  await test.setBalance({ address: from, value: parseEther("1") });
  const hash = await test.sendUnsignedTransaction({ from, to: ETH_REGISTRY, data });
  const receipt = await test.waitForTransactionReceipt({ hash });
  await test.stopImpersonatingAccount({ address: from });
  if (receipt.status !== "success") throw new Error(`tx from ${from} reverted`);
  return hash;
}
const id = BigInt(labelhash(LABEL));

step("2a. uni.eth owner -> grantRoles(labelhash, ROLE_SET_RESOLVER, RC Safe)");
console.log({ tx: await sendAs(NAME_OWNER, encodeFunctionData({ abi: registryAbi, functionName: "grantRoles", args: [id, ROLE_SET_RESOLVER, RC_SAFE] })) });
const hasRole = await test.readContract({ address: ETH_REGISTRY, abi: registryAbi, functionName: "hasRoles", args: [id, ROLE_SET_RESOLVER, RC_SAFE] });
console.log({ safeHasSetResolverRole: hasRole });
if (!hasRole) throw new Error("grantRoles did not take effect");

step("2b. RC Safe -> setResolver(labelhash, EntityResolver)");
console.log({ tx: await sendAs(RC_SAFE, encodeFunctionData({ abi: registryAbi, functionName: "setResolver", args: [id, resolver] })) });

step("3 + e2e A-F on the fork");
const docs = fixtureDocs();
const expect: Expect = {
  name: "uni.eth",
  subname: "acme-ops.uni.eth",
  records: {
    "uni.eth": {
      text: { name: "Uniswap", url: "https://uniswapfoundation.org", "com.twitter": "uniswapfnd", "id.entity": "uni.eth" },
      addr: (docs[0]!.addr as Record<string, string>)["60"],
      contenthash: docs[0]!.contenthash as string,
    },
    "acme-ops.uni.eth": { text: { name: "Acme Ops", "agent-endpoint[mcp]": "https://mcp.acme.example/", "id.entity": "acme-ops.uni.eth" }, addr: "0x848ce069f1f4f1a8f2a422eb2c849b5de29ef5fe" },
  },
};
const ok = report(await runE2E({ rpc: FORK, resolver, expect }));

step("rollback: RC Safe -> setResolver(labelhash, previous resolver)");
await sendAs(RC_SAFE, encodeFunctionData({ abi: registryAbi, functionName: "setResolver", args: [id, PREVIOUS_RESOLVER] }));
const n = namehash("uni.eth");
const [r, via] = await test.readContract({
  address: UNIVERSAL_RESOLVER,
  abi: universalResolverAbi,
  functionName: "resolve",
  args: [dnsEncode("uni.eth"), encodeFunctionData({ abi: profileAbi, functionName: "addr", args: [n] })],
});
const back = decodeFunctionResult({ abi: profileAbi, functionName: "addr", args: [n], data: r });
const rollbackOk = via.toLowerCase() === PREVIOUS_RESOLVER.toLowerCase() && back.toLowerCase() === NAME_OWNER.toLowerCase();
console.log({ resolver: via, addr: back, rollback: rollbackOk ? "PASS" : "FAIL" });

console.log(ok && rollbackOk ? "\nREHEARSAL PASS" : "\nREHEARSAL FAIL");
process.exit(ok && rollbackOk ? 0 : 1);
