/**
 * Rehearsal of the universe.eth subregistry wiring (EID-810) on a local Anvil fork of Ethereum mainnet.
 * Nothing is sent to mainnet. Resolution goes through the real Universal Resolver V2 and the live gateway.
 * 0. resolve unclaimed agents (baseline), 1. deploy a UserRegistry proxy through the ENS VerifiableFactory with
 * the root roles granted to the RC Safe, 2. impersonate the universe.eth owner: setSubregistry, 3. impersonate
 * the Safe: setParent, 4. resolve again (must match 0), 5. deploy UniverseRegistrar and, as the Safe,
 * grantRootRoles(REGISTRAR | RENEW), 6. one claim from an agent owner with a throwaway signer, then resolve the
 * claimed name and an unclaimed one.
 *   MAINNET_RPC=… pnpm --filter @ensv2-poc/contracts build && pnpm --filter @ensv2-poc/scripts rehearse-subregistry
 */
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import {
  createTestClient,
  encodeAbiParameters,
  encodeDeployData,
  encodeFunctionData,
  getAddress,
  http,
  keccak256,
  maxUint256,
  parseAbi,
  parseEther,
  publicActions,
  serializeSignature,
  toHex,
  zeroAddress,
  walletActions,
  type Address,
  type Hex,
} from "viem";
import { generatePrivateKey, privateKeyToAccount, sign } from "viem/accounts";
import { mainnet } from "viem/chains";

const RPC = process.env.MAINNET_RPC ?? (process.env.INFURA_KEY ? `https://mainnet.infura.io/v3/${process.env.INFURA_KEY}` : "");
if (!RPC) throw new Error("set MAINNET_RPC or INFURA_KEY");
const PORT = 8549;
const FORK = `http://127.0.0.1:${PORT}`;

const ETH_REGISTRY: Address = "0xf60aba43E1f7F3DAB1186Ff03B561401C9Df85E2";
const UNIVERSAL_RESOLVER: Address = "0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe";
const VERIFIABLE_FACTORY: Address = "0x77510ba162dfeA3d8989E3f0928a691B345730D2";
const USER_REGISTRY_IMPL: Address = "0xC927bCaA77cd7bE283518760896Be0CF3Cfbe08d";
const NAME_OWNER: Address = "0x9244B806744709D9C607a5E98E8F553d2467418A";
const RC_SAFE: Address = "0x834163C217FF4dAeE028f27cEEb6a7fAB51B02b7";
const USDC: Address = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48";
const IDENTITY_REGISTRY: Address = "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432";
const ENTITY_RESOLVER: Address = "0x2909C90C5B734AD9E0b71a321B6C1912172850a8";
/** Every root role and its admin, what a migrated name's owner gets on its own UserRegistry. */
const ALL_ROLES = BigInt("0x" + "1".repeat(64));
const REGISTRAR_ROLES = 0x10001n; // ROLE_REGISTRAR | ROLE_RENEW
const SALT = BigInt(keccak256(toHex("universe.eth subregistry")));
const CLAIM = { label: "agent-9999", agentId: 9999n }; // a mainnet agent (chainId 1) in the gateway index
const UNCLAIMED = ["minara-ai-6888.universe.eth", "agent-9998.universe.eth"];

const registryAbi = parseAbi([
  "function getSubregistry(string) view returns (address)",
  "function getResolver(string) view returns (address)",
  "function setSubregistry(uint256 anyId, address registry)",
  "function setParent(address parent, string label)",
  "function getParent() view returns (address, string)",
  "function roles(uint256 resource, address account) view returns (uint256)",
  "function hasRootRoles(uint256 roleBitmap, address account) view returns (bool)",
  "function grantRootRoles(uint256 roleBitmap, address account) returns (bool)",
  "function findOwner(string) view returns (address)",
  "function findExpiry(string) view returns (uint64)",
  "struct Grant { address account; uint256 roleBitmap; }",
  "function initialize(Grant[] grants)", // mainnet impl (Sourcify), not the 48b3e2d (address, uint256) form
]);
const factoryAbi = parseAbi([
  "function deployProxy(address implementation, uint256 salt, bytes data) returns (address)",
  "function predictProxyAddress(address deployer, uint256 salt) view returns (address)",
  "function verifyContract(address proxy) view returns (address)",
]);
const erc20Abi = parseAbi(["function approve(address,uint256) returns (bool)", "function balanceOf(address) view returns (uint256)"]);
const identityAbi = parseAbi(["function ownerOf(uint256) view returns (address)"]);
const artifact = JSON.parse(readFileSync(new URL("../../contracts/out/UniverseRegistrar.sol/UniverseRegistrar.json", import.meta.url), "utf8"));

const anvil = spawn("anvil", ["--fork-url", RPC, "--port", String(PORT), "--silent", "--chain-id", "1"], { stdio: "inherit" });
process.on("exit", () => anvil.kill());

const t = createTestClient({ mode: "anvil", chain: mainnet, transport: http(FORK, { timeout: 60_000 }) }).extend(publicActions).extend(walletActions);
for (let i = 0; ; i++) {
  try { await t.getChainId(); break; } catch { if (i > 60) throw new Error("anvil did not start"); await new Promise((r) => setTimeout(r, 500)); }
}

const results: { step: string; ok: boolean; detail?: unknown }[] = [];
const check = (step: string, ok: boolean, detail?: unknown) => { results.push({ step, ok, detail }); console.log(ok ? "PASS" : "FAIL", step, detail ?? ""); };

async function as(from: Address, to: Address | undefined, data: Hex) {
  await t.impersonateAccount({ address: from });
  await t.setBalance({ address: from, value: parseEther("10") });
  const hash = await t.sendTransaction({ account: from, to: to ?? null, data, chain: mainnet } as never);
  const r = await t.waitForTransactionReceipt({ hash });
  await t.stopImpersonatingAccount({ address: from });
  if (r.status !== "success") throw new Error(`tx from ${from} reverted`);
  return r;
}

async function resolveAll(names: string[]) {
  const out: Record<string, { addr: string | null; name: string | null }> = {};
  for (const n of names) {
    const [addr, name] = await Promise.all([
      t.getEnsAddress({ name: n, universalResolverAddress: UNIVERSAL_RESOLVER }).catch((e) => `error: ${(e as Error).message.split("\n")[0]}`),
      t.getEnsText({ name: n, key: "name", universalResolverAddress: UNIVERSAL_RESOLVER }).catch((e) => `error: ${(e as Error).message.split("\n")[0]}`),
    ]);
    out[n] = { addr: addr ?? null, name: name ?? null };
  }
  return out;
}

const names = [...UNCLAIMED, `${CLAIM.label}.universe.eth`];
const before = await resolveAll(names);
check("0 baseline resolves", Object.values(before).every((v) => v.addr && !String(v.addr).startsWith("error")), before);
check("0 universe has no subregistry", (await t.readContract({ address: ETH_REGISTRY, abi: registryAbi, functionName: "getSubregistry", args: ["universe"] })) === zeroAddress);

// 1. Deploy the UserRegistry proxy (any funded key; it ends up holding nothing)
const deployer = privateKeyToAccount(generatePrivateKey()).address;
const predicted = await t.readContract({ address: VERIFIABLE_FACTORY, abi: factoryAbi, functionName: "predictProxyAddress", args: [deployer, SALT] });
const init = encodeFunctionData({ abi: registryAbi, functionName: "initialize", args: [[{ account: RC_SAFE, roleBitmap: ALL_ROLES }]] });
const r1 = await as(deployer, VERIFIABLE_FACTORY, encodeFunctionData({ abi: factoryAbi, functionName: "deployProxy", args: [USER_REGISTRY_IMPL, SALT, init] }));
const sub = predicted;
check("1 proxy deployed at predicted address", (await t.getCode({ address: sub }))?.length! > 2, { sub, gas: r1.gasUsed });
check("1 factory verifies proxy -> UserRegistry impl", getAddress(await t.readContract({ address: VERIFIABLE_FACTORY, abi: factoryAbi, functionName: "verifyContract", args: [sub] })) === USER_REGISTRY_IMPL);
check("1 Safe holds all root roles", (await t.readContract({ address: sub, abi: registryAbi, functionName: "roles", args: [0n, RC_SAFE] })) === ALL_ROLES);
check("1 deployer holds nothing", (await t.readContract({ address: sub, abi: registryAbi, functionName: "roles", args: [0n, deployer] })) === 0n);

// 2. universe.eth owner sets the subregistry
const labelhashUniverse = BigInt(keccak256(toHex("universe")));
const r2 = await as(NAME_OWNER, ETH_REGISTRY, encodeFunctionData({ abi: registryAbi, functionName: "setSubregistry", args: [labelhashUniverse, sub] }));
check("2 getSubregistry(universe) = proxy", getAddress(await t.readContract({ address: ETH_REGISTRY, abi: registryAbi, functionName: "getSubregistry", args: ["universe"] })) === sub, { gas: r2.gasUsed });
check("2 resolver of universe unchanged", getAddress(await t.readContract({ address: ETH_REGISTRY, abi: registryAbi, functionName: "getResolver", args: ["universe"] })) === ENTITY_RESOLVER);

// 3. Safe sets the parent
const r3 = await as(RC_SAFE, sub, encodeFunctionData({ abi: registryAbi, functionName: "setParent", args: [ETH_REGISTRY, "universe"] }));
const parent = await t.readContract({ address: sub, abi: registryAbi, functionName: "getParent" });
check("3 getParent = (.eth registry, universe)", getAddress(parent[0]) === ETH_REGISTRY && parent[1] === "universe", { gas: r3.gasUsed });

// 4. Unclaimed names still resolve, same answers
const after = await resolveAll(names);
check("4 resolution unchanged after wiring", JSON.stringify(after) === JSON.stringify(before), after);

// 5. Registrar deploy + role grant
const signerKey = generatePrivateKey();
const signer = privateKeyToAccount(signerKey).address;
const deployData = encodeDeployData({
  abi: artifact.abi, bytecode: artifact.bytecode.object as Hex,
  args: [RC_SAFE, RC_SAFE, USDC, sub, IDENTITY_REGISTRY, ENTITY_RESOLVER, 8_000_000n, [signer]],
});
const r5 = await as(deployer, undefined, deployData);
const registrar = getAddress(r5.contractAddress!);
const r5b = await as(RC_SAFE, sub, encodeFunctionData({ abi: registryAbi, functionName: "grantRootRoles", args: [REGISTRAR_ROLES, registrar] }));
check("5 registrar holds REGISTRAR|RENEW on root", await t.readContract({ address: sub, abi: registryAbi, functionName: "hasRootRoles", args: [REGISTRAR_ROLES, registrar] }), { registrar, deployGas: r5.gasUsed, grantGas: r5b.gasUsed });
check("5 deployer still holds nothing", (await t.readContract({ address: sub, abi: registryAbi, functionName: "roles", args: [0n, deployer] })) === 0n);

// 6. One claim
const holder = await t.readContract({ address: IDENTITY_REGISTRY, abi: identityAbi, functionName: "ownerOf", args: [CLAIM.agentId] });
const att = { agentId: CLAIM.agentId, agentChainId: 1n, claimer: holder, nonce: 1n, deadline: BigInt(Math.floor(Date.now() / 1000) + 3600), signature: "0x" as Hex };
const digest = (await t.readContract({ address: registrar, abi: artifact.abi, functionName: "claimDigest", args: [CLAIM.label, att] })) as Hex;
att.signature = serializeSignature(await sign({ hash: digest, privateKey: signerKey }));
// FiatToken v2.2 keeps balances in `balanceAndBlacklistStates` at slot 9 (anvil_dealERC20 cannot find it)
await t.setStorageAt({ address: USDC, index: keccak256(encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [holder, 9n])), value: toHex(100_000_000n, { size: 32 }) });
await as(holder, USDC, encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [registrar, maxUint256] }));
const safeUsdc0 = await t.readContract({ address: USDC, abi: erc20Abi, functionName: "balanceOf", args: [RC_SAFE] });
const r6 = await as(holder, registrar, encodeFunctionData({ abi: artifact.abi, functionName: "claim", args: [CLAIM.label, 365n * 86400n, att] }));
const safeUsdc1 = await t.readContract({ address: USDC, abi: erc20Abi, functionName: "balanceOf", args: [RC_SAFE] });
const owner = await t.readContract({ address: sub, abi: registryAbi, functionName: "findOwner", args: [CLAIM.label] });
check("6 claimed name owned by agent owner", getAddress(owner) === getAddress(holder), { holder, gas: r6.gasUsed });
check("6 Safe received 8 USDC", safeUsdc1 - safeUsdc0 === 8_000_000n);
check("6 claimed name resolver = EntityResolver", getAddress(await t.readContract({ address: sub, abi: registryAbi, functionName: "getResolver", args: [CLAIM.label] })) === ENTITY_RESOLVER);
const afterClaim = await resolveAll(names);
check("6 all names resolve the same after the claim", JSON.stringify(afterClaim) === JSON.stringify(before), afterClaim);

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} passed`);
process.exit(failed.length ? 1 : 0);
