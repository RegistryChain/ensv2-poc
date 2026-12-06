/**
 * EID-803 end-to-end tests A-F. Read-only; no keys needed.
 *   SEPOLIA_RPC=… RESOLVER_ADDRESS=0x… EXPECT_FILE=expect.json pnpm --filter @ensv2-poc/scripts e2e
 * EXPECT_FILE: { "name": "uni.eth", "subname"?: "x.uni.eth", "records": { "<name>": { "text": {k: v}, "addr"?: "0x…", "contenthash"?: "0x…" } } }
 * built from the EntityId.entities documents the gateway serves (test C compares the gateway answer to it).
 * Name keys (`id.entity`, `member-entity-id[i]`, `relationship-end-node-id[i]`) are served through the gateway's
 * `presentName` (EID-804): write the expected value as the document's value after that map, e.g. `id.entity` of
 * `uni.eth` is `uni.eth`, not `uniswap.dao.entity.id`; of `<slug>.uni.eth` it is `<slug>.uni.eth`.
 */
import { readFileSync } from "node:fs";
import {
  BaseError,
  ContractFunctionRevertedError,
  decodeAbiParameters,
  decodeErrorResult,
  decodeFunctionResult,
  encodeAbiParameters,
  encodeFunctionData,
  getAddress,
  namehash,
  type Address,
  type Hex,
} from "viem";
import { generatePrivateKey, privateKeyToAccount, sign } from "viem/accounts";
import { makeSignatureHash } from "./digest.js";
import { checkRegistry } from "./verify-registry.js";
import { client, dnsEncode, entityResolverAbi, env, profileAbi, UNIVERSAL_RESOLVER, universalResolverAbi } from "./sepolia.js";

export interface Expect {
  name: string;
  subname?: string;
  records: Record<string, { text: Record<string, string>; addr?: string; contenthash?: string }>;
}

type Result = { test: string; ok: boolean; detail: unknown };

function revertData(e: unknown): Hex | undefined {
  if (e instanceof BaseError) {
    const r = e.walk((x) => x instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
    if (r?.raw) return r.raw;
    const withData = e.walk((x) => typeof (x as { data?: unknown }).data === "string") as { data?: Hex } | null;
    if (withData?.data) return withData.data;
  }
  return undefined;
}

const fill = (url: string, sender: Address, data: Hex) => url.replace("{sender}", sender.toLowerCase()).replace("{data}", data);

export async function runE2E(opts: { rpc: string; resolver: Address; expect: Expect; v1?: boolean }): Promise<Result[]> {
  const { rpc, resolver, expect: ex } = opts;
  const out: Result[] = [];
  const raw = client(rpc, { ccip: false }); // ccipRead off: we want to see the OffchainLookup
  const c = client(rpc);
  const label = ex.name.replace(/\.eth$/, "");
  const node = namehash(ex.name);
  const want = ex.records[ex.name]!;

  // A. Registry
  const a = await checkRegistry(rpc, label, resolver);
  out.push({ test: "A registry", ok: a.ok, detail: a });

  // B. OffchainLookup
  const inner = encodeFunctionData({ abi: profileAbi, functionName: "text", args: [node, "name"] });
  const request = encodeFunctionData({ abi: entityResolverAbi, functionName: "resolve", args: [dnsEncode(ex.name), inner] });
  let lookup: { sender: Address; urls: readonly string[]; callData: Hex; callbackFunction: Hex; extraData: Hex } | undefined;
  try {
    await raw.call({ to: resolver, data: request });
  } catch (e) {
    const data = revertData(e);
    if (data) {
      const d = decodeErrorResult({ abi: entityResolverAbi, data });
      if (d.errorName === "OffchainLookup") {
        const [sender, urls, callData, callbackFunction, extraData] = d.args;
        lookup = { sender, urls, callData, callbackFunction, extraData };
      }
    }
  }
  const bOk =
    !!lookup &&
    getAddress(lookup.sender) === getAddress(resolver) &&
    lookup.urls.length > 0 &&
    lookup.urls[0]!.includes("{sender}") &&
    lookup.urls[0]!.includes("{data}") &&
    lookup.callData === request &&
    lookup.callbackFunction === "0xf4d4d2f8" &&
    lookup.extraData === encodeAbiParameters([{ type: "bytes" }, { type: "address" }], [request, resolver]);
  out.push({ test: "B OffchainLookup", ok: bOk, detail: lookup });
  if (!lookup) return out;

  // C. Gateway data
  const url = fill(lookup.urls[0]!, resolver, lookup.callData);
  const res = await fetch(url);
  const body = (await res.json()) as { data: Hex };
  const [result, expires, sig] = decodeAbiParameters([{ type: "bytes" }, { type: "uint64" }, { type: "bytes" }], body.data);
  const served = decodeAbiParameters([{ type: "string" }], result)[0];
  out.push({ test: "C gateway data", ok: res.status === 200 && served === want.text.name, detail: { url, status: res.status, served, expected: want.text.name, expires: expires.toString() } });

  // D. Signatures
  const proof = (response: Hex) =>
    c.readContract({ address: resolver, abi: entityResolverAbi, functionName: "resolveWithProof", args: [response, lookup!.extraData] });
  const reverts = async (response: Hex) => proof(response).then(() => false, () => true);
  const enc = (r: Hex, x: bigint, s: Hex) => encodeAbiParameters([{ type: "bytes" }, { type: "uint64" }, { type: "bytes" }], [r, x, s]);
  const tampered = (result.slice(0, -2) + (result.endsWith("00") ? "01" : "00")) as Hex;
  const randomKey = generatePrivateKey();
  const foreignSig = await sign({ hash: makeSignatureHash(resolver, expires, lookup.callData, result), privateKey: randomKey, to: "hex" });
  const d = {
    valid: (await proof(body.data)) === result,
    tamperedResultRejected: await reverts(enc(tampered, expires, sig)),
    pastExpiryRejected: await reverts(enc(result, 1n, sig)),
    foreignSignerRejected: await reverts(enc(result, expires, foreignSig)),
    foreignSigner: privateKeyToAccount(randomKey).address,
  };
  out.push({ test: "D signatures", ok: d.valid && d.tamperedResultRejected && d.pastExpiryRejected && d.foreignSignerRejected, detail: d });

  // E. Universal Resolver V2 (CCIP-Read on)
  const ur = async (name: string, data: Hex) =>
    c.readContract({ address: UNIVERSAL_RESOLVER, abi: universalResolverAbi, functionName: "resolve", args: [dnsEncode(name), data] });
  const eDetail: Record<string, unknown> = {};
  let eOk = true;
  for (const name of [ex.name, ...(ex.subname ? [ex.subname] : [])]) {
    const rec = ex.records[name]!;
    const n = namehash(name);
    for (const [key, value] of Object.entries(rec.text)) {
      const [r, via] = await ur(name, encodeFunctionData({ abi: profileAbi, functionName: "text", args: [n, key] }));
      const got = decodeFunctionResult({ abi: profileAbi, functionName: "text", data: r });
      eDetail[`${name} text(${key})`] = { got, raw: r, resolver: via };
      eOk &&= got === value && getAddress(via) === getAddress(resolver);
    }
    if (rec.addr) {
      const [r, via] = await ur(name, encodeFunctionData({ abi: profileAbi, functionName: "addr", args: [n] }));
      const got = decodeFunctionResult({ abi: profileAbi, functionName: "addr", args: [n], data: r });
      eDetail[`${name} addr`] = { got, raw: r, resolver: via };
      eOk &&= getAddress(got) === getAddress(rec.addr);
    }
    if (rec.contenthash) {
      const [r] = await ur(name, encodeFunctionData({ abi: profileAbi, functionName: "contenthash", args: [n] }));
      const got = decodeFunctionResult({ abi: profileAbi, functionName: "contenthash", data: r });
      eDetail[`${name} contenthash`] = { got, raw: r };
      eOk &&= got.toLowerCase() === rec.contenthash.toLowerCase();
    }
  }
  out.push({ test: "E Universal Resolver V2", ok: eOk, detail: eDetail });

  // F. V1 regression
  if (opts.v1 !== false) {
    const v1 = "new-test-venture.testnet.entity.id";
    const n = namehash(v1);
    const [t] = await ur(v1, encodeFunctionData({ abi: profileAbi, functionName: "text", args: [n, "name"] }));
    const [ad] = await ur(v1, encodeFunctionData({ abi: profileAbi, functionName: "addr", args: [n] }));
    const text = decodeFunctionResult({ abi: profileAbi, functionName: "text", data: t });
    const addr = decodeFunctionResult({ abi: profileAbi, functionName: "addr", args: [n], data: ad });
    out.push({
      test: "F V1 regression",
      ok: text === "new-test Venture" && getAddress(addr) === "0x848cE069f1f4F1A8f2A422eb2c849B5DE29Ef5fE",
      detail: { name: v1, text, addr },
    });
  }
  return out;
}

export function report(results: Result[]): boolean {
  for (const r of results) console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.test}\n${JSON.stringify(r.detail, (_, v) => (typeof v === "bigint" ? v.toString() : v), 2)}\n`);
  const ok = results.length >= 5 && results.every((r) => r.ok);
  console.log(ok ? "ALL PASS" : "FAILED");
  return ok;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const expect = JSON.parse(readFileSync(env("EXPECT_FILE"), "utf8")) as Expect;
  const ok = report(await runE2E({ rpc: env("SEPOLIA_RPC", "https://ethereum-sepolia-rpc.publicnode.com"), resolver: env("RESOLVER_ADDRESS") as Address, expect }));
  process.exit(ok ? 0 : 1);
}
