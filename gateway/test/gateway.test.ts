import { MongoClient } from "mongodb";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  decodeAbiParameters,
  decodeFunctionResult,
  encodeFunctionData,
  namehash,
  recoverAddress,
  toHex,
  type Hex,
} from "viem";
import { packetToBytes } from "viem/ens";
import { makeApp } from "../src/app.js";
import { resolverAbi } from "../src/resolve.js";
import { MemoryReputationStore } from "../src/reputation.js";
import { makeSignatureHash, signerAddress } from "../src/signer.js";
import { MongoEntityStore } from "../src/store.js";
import { fixtureDocs, MAP } from "./helpers.js";

const KEY = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d" as Hex; // test-only (Anvil #1)
const SENDER = "0x2222222222222222222222222222222222222222";
const NOW = 1_800_000_000;
const TTL = 3600;

let mongod: MongoMemoryServer;
let store: MongoEntityStore;
let app: ReturnType<typeof makeApp>;
const reputation = new MemoryReputationStore();

beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  const client = new MongoClient(mongod.getUri());
  await client.db("agents").collection("entities").insertMany(fixtureDocs() as never[]);
  await client.close();
  store = MongoEntityStore.connect(mongod.getUri(), "agents", "entities");
  app = makeApp({ store, map: MAP, privateKey: KEY, ttlSeconds: TTL, reputation, now: () => NOW, log: () => {} });
}, 120_000);

afterAll(async () => {
  await store?.close();
  await mongod?.stop();
});

const dns = (name: string) => toHex(packetToBytes(name));
const resolveCall = (name: string, inner: Hex) =>
  encodeFunctionData({ abi: resolverAbi, functionName: "resolve", args: [dns(name), inner] });
const textCall = (name: string, key: string) =>
  encodeFunctionData({ abi: resolverAbi, functionName: "text", args: [namehash(name), key] });
const addrCall = (name: string) => encodeFunctionData({ abi: resolverAbi, functionName: "addr", args: [namehash(name)] });
const addrCoinCall = (name: string, coin: bigint) =>
  encodeFunctionData({ abi: resolverAbi, functionName: "addr", args: [namehash(name), coin] });
const contenthashCall = (name: string) =>
  encodeFunctionData({ abi: resolverAbi, functionName: "contenthash", args: [namehash(name)] });

async function get(request: Hex, sender = SENDER) {
  return app.request(`/${sender}/${request}.json`);
}

/** Fetch, check the signature exactly as EntityResolver does, return the result bytes. */
async function query(request: Hex): Promise<Hex> {
  const res = await get(request);
  expect(res.status).toBe(200);
  const { data } = (await res.json()) as { data: Hex };
  const [result, expires, sig] = decodeAbiParameters([{ type: "bytes" }, { type: "uint64" }, { type: "bytes" }], data);
  expect(expires).toBe(BigInt(NOW + TTL));
  const digest = makeSignatureHash(SENDER, expires, request, result);
  expect(await recoverAddress({ hash: digest, signature: sig })).toBe(signerAddress(KEY));
  return result;
}

const asString = (r: Hex) => decodeAbiParameters([{ type: "string" }], r)[0];
const asBytes = (r: Hex) => decodeAbiParameters([{ type: "bytes" }], r)[0];

describe("V2 gateway on the record store (mongodb-memory-server)", () => {
  it("text() on the root name reads POC_ROOT_RECORD", async () => {
    expect(asString(await query(resolveCall("uni.eth", textCall("uni.eth", "name"))))).toBe("Uniswap");
    expect(asString(await query(resolveCall("uni.eth", textCall("uni.eth", "url"))))).toBe("https://uniswapfoundation.org");
    expect(asString(await query(resolveCall("uni.eth", textCall("uni.eth", "com.github"))))).toBe("Uniswap");
  });

  it("private keys are not served", async () => {
    expect(asString(await query(resolveCall("uni.eth", textCall("uni.eth", "id.entity.source-record-id"))))).toBe("");
  });

  it("wildcard subname maps to the first existing <slug>.<suffix>", async () => {
    const name = "acme-ops.uni.eth";
    expect(asString(await query(resolveCall(name, textCall(name, "name"))))).toBe("Acme Ops");
    expect(asString(await query(resolveCall(name, textCall(name, "agent-endpoint[mcp]"))))).toBe("https://mcp.acme.example/");
  });

  it("short names: agents (ai) first, then companies (public)", async () => {
    // acme-ops exists as an agent and as a company: the agent wins.
    expect(asString(await query(resolveCall("acme-ops.uni.eth", textCall("acme-ops.uni.eth", "name"))))).toBe("Acme Ops");
    // acme-robotics exists only as a company: found under public.registry.test.
    const name = "acme-robotics.uni.eth";
    expect(asString(await query(resolveCall(name, textCall(name, "name"))))).toBe("Acme Robotics");
    expect(asString(await query(resolveCall(name, textCall(name, "id.entity"))))).toBe("acme-robotics.uni.eth");
  });

  it("id.entity is presented under the served name, never as the store _id", async () => {
    expect(asString(await query(resolveCall("uni.eth", textCall("uni.eth", "id.entity"))))).toBe("uni.eth");
    const name = "acme-ops.uni.eth";
    expect(asString(await query(resolveCall(name, textCall(name, "id.entity"))))).toBe("acme-ops.uni.eth");
    expect(asString(await query(textCall("uni.eth", "id.entity")))).toBe("uni.eth"); // legacy bare getter
  });

  it("Record name references are presented under the served name; other values are unchanged", async () => {
    const name = "linked-ops.uni.eth";
    const t = async (key: string) => asString(await query(resolveCall(name, textCall(name, key))));
    expect(await t("member-entity-id[0]")).toBe("acme-ops.uni.eth");
    expect(await t("member-entity-id[1]")).toBe("acme-robotics.uni.eth"); // public.registry.test is in the suffix list
    expect(await t("relationship-end-node-id[0]")).toBe("uni.eth"); // POC_ROOT_RECORD
    expect(await t("relationship-end-node-id[1]")).toBe("acme-robotics.us-de.registry.test"); // suffix not served
    expect(await t("url")).toBe("https://linked-ops.ai.registry.test"); // a website, not a name
    expect(await t("member-entity-id[2]")).toBe("");
  });

  it("addr(bytes32) and addr(bytes32,coinType)", async () => {
    const r = await query(resolveCall("uni.eth", addrCall("uni.eth")));
    expect(decodeFunctionResult({ abi: resolverAbi, functionName: "addr", args: [namehash("uni.eth")], data: r })).toBe(
      "0x1a9C8182C09F50C8318d769245beA52c32BE35BC",
    );
    expect(asBytes(await query(resolveCall("uni.eth", addrCoinCall("uni.eth", 60n))))).toBe(
      "0x1a9c8182c09f50c8318d769245bea52c32be35bc",
    );
    expect(asBytes(await query(resolveCall("acme-ops.uni.eth", addrCoinCall("acme-ops.uni.eth", 2147492101n))))).toBe(
      "0x848ce069f1f4f1a8f2a422eb2c849b5de29ef5fe",
    );
    expect(asBytes(await query(resolveCall("uni.eth", addrCoinCall("uni.eth", 0n))))).toBe("0x"); // BTC: not stored
  });

  it("contenthash", async () => {
    expect(asBytes(await query(resolveCall("uni.eth", contenthashCall("uni.eth"))))).toBe(
      "0xe301017012201b6a5b6b0b2b5e0ef2f0b0c7d8d7a5b8a2e6f3c2b1a0f9e8d7c6b5a4f3e2d1c0b9a8",
    );
    expect(asBytes(await query(resolveCall("acme-ops.uni.eth", contenthashCall("acme-ops.uni.eth"))))).toBe("0x");
  });

  it("unknown names answer empty values, never an error", async () => {
    for (const name of ["nobody.uni.eth", "vitalik.eth", "uniswap.dao.registry.test"]) {
      expect(asString(await query(resolveCall(name, textCall(name, "name"))))).toBe("");
      const a = await query(resolveCall(name, addrCall(name)));
      expect(decodeAbiParameters([{ type: "address" }], a)[0]).toBe("0x0000000000000000000000000000000000000000");
    }
  });

  it("multicall round-trips", async () => {
    const calls = [textCall("uni.eth", "name"), addrCall("uni.eth"), textCall("uni.eth", "avatar")];
    const inner = encodeFunctionData({ abi: resolverAbi, functionName: "multicall", args: [calls] });
    const [results] = decodeAbiParameters([{ type: "bytes[]" }], await query(resolveCall("uni.eth", inner)));
    expect(results).toHaveLength(3);
    expect(asString(results[0]!)).toBe("Uniswap");
    expect(decodeAbiParameters([{ type: "address" }], results[1]!)[0]).toBe("0x1a9C8182C09F50C8318d769245beA52c32BE35BC");
    expect(asString(results[2]!)).toBe("ipfs://QmdNntEZMnen3QE9GfHG4heeqMJkFjxQ9BDof4m8xzV6UT");
  });

  it("multicall applies the same name presentation", async () => {
    const name = "linked-ops.uni.eth";
    const calls = [textCall(name, "id.entity"), textCall(name, "member-entity-id[0]"), textCall(name, "relationship-end-node-id[0]"), textCall(name, "url")];
    const inner = encodeFunctionData({ abi: resolverAbi, functionName: "multicall", args: [calls] });
    const [results] = decodeAbiParameters([{ type: "bytes[]" }], await query(resolveCall(name, inner)));
    expect(results.map((r) => asString(r))).toEqual(["linked-ops.uni.eth", "acme-ops.uni.eth", "uni.eth", "https://linked-ops.ai.registry.test"]);
  });

  it("legacy bare getters answer for <label>.eth only", async () => {
    expect(asString(await query(textCall("uni.eth", "name")))).toBe("Uniswap");
    expect(asString(await query(textCall("acme-ops.uni.eth", "name")))).toBe("");
  });

  it("POST { sender, data } gives the same payload as GET", async () => {
    const request = resolveCall("uni.eth", textCall("uni.eth", "name"));
    const viaGet = await (await get(request)).json();
    const viaPost = await (
      await app.request("/", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ sender: SENDER, data: request }) })
    ).json();
    expect(viaPost).toEqual(viaGet);
  });

  it("CORS is open", async () => {
    const res = await get(resolveCall("uni.eth", textCall("uni.eth", "name")));
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
  });

  it("bad requests get 400 with a message", async () => {
    expect((await get("0xdeadbeef" as Hex)).status).toBe(400);
    expect((await get(resolveCall("uni.eth", "0x12345678"))).status).toBe(400);
    expect((await get(resolveCall("uni.eth", textCall("uni.eth", "name")), "not-an-address")).status).toBe(400);
    expect((await app.request("/", { method: "POST", body: "nope" })).status).toBe(400);
  });

  it("owner-kyc and ownerKyc follow the owner's zkPassport row", async () => {
    const name = "acme-ops.uni.eth";
    const kyc = async () => asString(await query(resolveCall(name, textCall(name, "owner-kyc"))));
    const ownerKyc = async () => ((await (await app.request(`/agents/${name}`)).json()) as { ownerKyc: string }).ownerKyc;
    expect(await kyc()).toBe("");
    expect(await ownerKyc()).toBe("");
    await reputation.setZkPassport("0x1111111111111111111111111111111111111111", { verified: true, verifiedAt: "2026-12-06", idHash: `0x${"ab".repeat(32)}` });
    expect(await kyc()).toBe("zkpassport");
    expect(await ownerKyc()).toBe("zkpassport");
    expect(asString(await query(resolveCall("linked-ops.uni.eth", textCall("linked-ops.uni.eth", "owner-kyc"))))).toBe(""); // no owner
  });

  it("health shows the signer address, not the key", async () => {
    const body = (await (await app.request("/health")).json()) as Record<string, unknown>;
    expect(body).toEqual({ ok: true, signer: signerAddress(KEY), name: "uni.eth" });
  });
});
