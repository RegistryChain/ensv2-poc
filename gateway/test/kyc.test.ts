import { MongoClient } from "mongodb";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { decodeAbiParameters, encodeFunctionData, namehash, toHex, type Hex } from "viem";
import { packetToBytes } from "viem/ens";
import { makeApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { MemoryReputationStore, MongoReputationStore, type ReputationStore } from "../src/reputation.js";
import { answer, resolverAbi } from "../src/resolve.js";
import { MemoryEntityStore, type EntityDocument } from "../src/store.js";
import { fixtureDocs, MAP } from "./helpers.js";

// The zkPassport SDK is mocked at the module boundary: `verify()` answers what each test sets.
const sdk = vi.hoisted(() => {
  const verify = vi.fn();
  class ZKPassport {
    constructor(readonly domain: string) {}
    createQuery() {
      const query: Record<string, unknown> = {};
      const builder = {
        bind: (key: string, value: string) => {
          query.bind = { [key]: value };
          return builder;
        },
        done: () => ({ query }),
      };
      return builder;
    }
    verify(args: Record<string, unknown>) {
      return verify({ ...args, domain: this.domain });
    }
  }
  return { verify, module: { ZKPassport, NullifierType: { NON_SALTED: 0 } } };
});
vi.mock("../src/zkpassport-sdk.js", () => ({ loadZkPassportSdk: () => sdk.module }));

const KEY = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d" as Hex; // test-only (Anvil #1)
const OWNER = "0x1111111111111111111111111111111111111111"; // owner of the acme-ops fixture
const OTHER = "0x3333333333333333333333333333333333333333";
const NOW = 1_796_558_400; // 2026-12-06
const ZK = { domain: "universe.example", scope: "universe.eth", devMode: true };
const ROW = { verified: true, verifiedAt: "2026-12-06", idHash: `0x${"ab".repeat(32)}` };

const dns = (name: string) => toHex(packetToBytes(name));
const textCall = (name: string, key: string) =>
  encodeFunctionData({ abi: resolverAbi, functionName: "text", args: [namehash(name), key] });
const resolveText = (name: string, key: string) =>
  encodeFunctionData({ abi: resolverAbi, functionName: "resolve", args: [dns(name), textCall(name, key)] });
const asString = (r: Hex) => decodeAbiParameters([{ type: "string" }], r)[0];

describe("owner-kyc text record", () => {
  const store = new MemoryEntityStore(fixtureDocs());
  const kyc = async (reputation?: ReputationStore, s = store) =>
    asString((await answer(resolveText("acme-ops.uni.eth", "owner-kyc"), s, MAP, { reputation, log: () => {} })).result);

  it("answers zkpassport for a verified owner, empty without a row or with verified false", async () => {
    expect(await kyc(new MemoryReputationStore([{ _id: OWNER, zkpassport: ROW }]))).toBe("zkpassport");
    expect(await kyc(new MemoryReputationStore([{ _id: OWNER.toUpperCase().replace("0X", "0x"), zkpassport: ROW }]))).toBe("zkpassport");
    expect(await kyc(new MemoryReputationStore())).toBe("");
    expect(await kyc(new MemoryReputationStore([{ _id: OWNER, zkpassport: { ...ROW, verified: false } }]))).toBe("");
    expect(await kyc(new MemoryReputationStore([{ _id: OTHER, zkpassport: ROW }]))).toBe("");
    expect(await kyc(undefined)).toBe("");
  });

  it("ignores an owner-kyc value stored in the agent index", async () => {
    const spoofed = fixtureDocs().map((d) => (d._id === "acme-ops.ai.registry.test" ? { ...d, "owner-kyc": "zkpassport" } : d));
    expect(await kyc(new MemoryReputationStore(), new MemoryEntityStore(spoofed))).toBe("");
  });

  it("a failing reputation store leaves the label empty and other records answer", async () => {
    const broken: ReputationStore = {
      zkPassportVerified: () => Promise.reject(new Error("not authorized")),
      setZkPassport: () => Promise.reject(new Error("not authorized")),
      gitcoinScores: () => Promise.reject(new Error("not authorized")),
      setGitcoin: () => Promise.reject(new Error("not authorized")),
    };
    expect(await kyc(broken)).toBe("");
    const name = asString((await answer(resolveText("acme-ops.uni.eth", "name"), store, MAP, { reputation: broken })).result);
    expect(name).toBe("Acme Ops");
  });

  it("looks the owner up only when the call asks for owner-kyc", async () => {
    const reputation = new MemoryReputationStore([{ _id: OWNER, zkpassport: ROW }]);
    const spy = vi.spyOn(reputation, "zkPassportVerified");
    await answer(resolveText("acme-ops.uni.eth", "name"), store, MAP, { reputation });
    expect(spy).not.toHaveBeenCalled();
    const inner = encodeFunctionData({
      abi: resolverAbi,
      functionName: "multicall",
      args: [[textCall("acme-ops.uni.eth", "name"), textCall("acme-ops.uni.eth", "owner-kyc")]],
    });
    const call = encodeFunctionData({ abi: resolverAbi, functionName: "resolve", args: [dns("acme-ops.uni.eth"), inner] });
    const [results] = decodeAbiParameters([{ type: "bytes[]" }], (await answer(call, store, MAP, { reputation })).result);
    expect(results.map((r) => asString(r))).toEqual(["Acme Ops", "zkpassport"]);
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe("POST /kyc/zkpassport", () => {
  let reputation: MemoryReputationStore;
  let app: ReturnType<typeof makeApp>;
  const post = (body: unknown, a = app) =>
    a.request("/kyc/zkpassport", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const proof = (wallet: string, bound = wallet) => ({ wallet, proofs: [{ name: "outer", proof: "0x01" }], queryResult: { bind: { user_address: bound } } });

  beforeEach(() => {
    sdk.verify.mockReset();
    reputation = new MemoryReputationStore();
    app = makeApp({ store: new MemoryEntityStore(fixtureDocs()), map: MAP, privateKey: KEY, ttlSeconds: 3600, reputation, zkpassport: ZK, now: () => NOW, log: () => {} });
  });

  it("verifies against the query rebuilt server-side and stores the wallet, then serves the label", async () => {
    sdk.verify.mockResolvedValue({ verified: true, uniqueIdentifier: "12345678901234567890", uniqueIdentifierType: 0 });
    const res = await post(proof(OWNER));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ wallet: OWNER, ownerKyc: "zkpassport", verifiedAt: "2026-12-06" });
    const args = sdk.verify.mock.calls[0]![0];
    expect(args).toMatchObject({ originalQuery: { bind: { user_address: OWNER } }, scope: "universe.eth", devMode: true, uniqueIdentifierType: 0 });
    const row = reputation.rows.get(OWNER)!;
    expect(row.zkpassport).toEqual({ verified: true, verifiedAt: "2026-12-06", idHash: expect.stringMatching(/^0x[0-9a-f]{64}$/) });
    expect(row.zkpassport!.idHash).not.toContain("12345678901234567890");
    expect(((await (await app.request("/agents/acme-ops.uni.eth")).json()) as { ownerKyc: string }).ownerKyc).toBe("zkpassport");
  });

  it("verifies on any of the site's domains, the main one by default, and refuses others", async () => {
    sdk.verify.mockResolvedValue({ verified: true, uniqueIdentifier: "1", uniqueIdentifierType: 0 });
    const two = makeApp({ store: new MemoryEntityStore(fixtureDocs()), map: MAP, privateKey: KEY, ttlSeconds: 3600, reputation, zkpassport: { ...ZK, domains: ["universe.example", "alias.example"] }, now: () => NOW, log: () => {} });
    expect(await (await two.request("/kyc/zkpassport")).json()).toMatchObject({ domain: "universe.example", domains: ["universe.example", "alias.example"] });
    expect((await post({ ...proof(OWNER), domain: "Alias.Example" }, two)).status).toBe(200);
    expect(sdk.verify.mock.calls[0]![0]).toMatchObject({ domain: "alias.example" });
    expect((await post(proof(OWNER), two)).status).toBe(200);
    expect(sdk.verify.mock.calls[1]![0]).toMatchObject({ domain: "universe.example" });
    expect((await post({ ...proof(OWNER), domain: "evil.example" }, two)).status).toBe(400);
    expect(sdk.verify).toHaveBeenCalledTimes(2);
  });

  it("stores nothing when the proof does not verify", async () => {
    sdk.verify.mockResolvedValue({ verified: false, uniqueIdentifier: undefined, uniqueIdentifierType: undefined });
    expect((await post(proof(OWNER))).status).toBe(403);
    expect(reputation.rows.size).toBe(0);
  });

  it("stores nothing without a unique identifier", async () => {
    sdk.verify.mockResolvedValue({ verified: true, uniqueIdentifier: undefined, uniqueIdentifierType: undefined });
    expect((await post(proof(OWNER))).status).toBe(403);
    expect(reputation.rows.size).toBe(0);
  });

  it("rejects a proof bound to another wallet without verifying it", async () => {
    sdk.verify.mockResolvedValue({ verified: true, uniqueIdentifier: "1", uniqueIdentifierType: 0 });
    const res = await post(proof(OWNER, OTHER));
    expect(res.status).toBe(403);
    expect(((await res.json()) as { message: string }).message).toMatch(/not bound to this wallet/);
    expect(sdk.verify).not.toHaveBeenCalled();
    expect(reputation.rows.size).toBe(0);
  });

  it("rejects malformed bodies", async () => {
    expect((await post({ ...proof(OWNER), wallet: "nope" })).status).toBe(400);
    expect((await post({ ...proof(OWNER), proofs: [] })).status).toBe(400);
    expect((await post({ wallet: OWNER, proofs: [{}] })).status).toBe(400);
    expect((await app.request("/kyc/zkpassport", { method: "POST", body: "nope" })).status).toBe(400);
    expect(sdk.verify).not.toHaveBeenCalled();
  });

  it("GET gives the settings the button must use; both answer 503 when verification is off", async () => {
    expect(await (await app.request("/kyc/zkpassport")).json()).toEqual({ ...ZK, domains: ["universe.example"], uniqueIdentifierType: "non-salted" });
    const off = makeApp({ store: new MemoryEntityStore(), map: MAP, privateKey: KEY, ttlSeconds: 3600, reputation, log: () => {} });
    expect((await off.request("/kyc/zkpassport")).status).toBe(503);
    expect((await post(proof(OWNER), off)).status).toBe(503);
  });
});

describe("config", () => {
  const ENV = { GATEWAY_V2_PRIVATE_KEY: `0x${"11".repeat(32)}`, ENTITY_STORE_URL: "mongodb://reader@x/y", ENTITY_STORE_DB: "agents", ENTITY_NAME_SUFFIXES: "ai.registry.test", POC_LABEL: "universe", POC_ROOT_ADDR: OWNER };

  it("reads the reputation through the agent-index URL unless REPUTATION_STORE_URL is set; zkPassport off by default", () => {
    expect(loadConfig(ENV).reputation).toEqual({ url: "mongodb://reader@x/y", collection: "agent-reputation", maxAgeDays: 30 });
    expect(loadConfig(ENV).zkpassport).toBeUndefined();
    const on = loadConfig({ ...ENV, REPUTATION_STORE_URL: "mongodb://writer@x/y", REPUTATION_COLLECTION: "rep", ZKPASSPORT_DOMAIN: "Universe.Example", ZKPASSPORT_DEV_MODE: "true" });
    expect(on.reputation).toEqual({ url: "mongodb://writer@x/y", collection: "rep", maxAgeDays: 30 });
    expect(on.zkpassport).toEqual({ domain: "universe.example", scope: "universe.eth", devMode: true });
    const both = loadConfig({ ...ENV, REPUTATION_STORE_URL: "mongodb://writer@x/y", ZKPASSPORT_DOMAIN: "universe.example, Alias.Example" });
    expect(both.zkpassport).toMatchObject({ domain: "universe.example", domains: ["universe.example", "alias.example"] });
  });

  it("refuses zkPassport without a write connection, and junk values", () => {
    expect(() => loadConfig({ ...ENV, ZKPASSPORT_DOMAIN: "universe.example" })).toThrow(/REPUTATION_STORE_URL/);
    const w = { ...ENV, REPUTATION_STORE_URL: "mongodb://writer@x/y" };
    expect(() => loadConfig({ ...w, ZKPASSPORT_DOMAIN: "https://universe.example/" })).toThrow(/ZKPASSPORT_DOMAIN/);
    expect(() => loadConfig({ ...w, ZKPASSPORT_DOMAIN: "universe.example", ZKPASSPORT_DEV_MODE: "yes" })).toThrow(/ZKPASSPORT_DEV_MODE/);
  });
});

describe("agent-reputation rows hold no personal data (mongodb-memory-server)", () => {
  let mongod: MongoMemoryServer;
  let client: MongoClient;
  let store: MongoReputationStore;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    client = new MongoClient(mongod.getUri());
    store = MongoReputationStore.connect(mongod.getUri(), "agents", "agent-reputation");
  }, 120_000);

  afterAll(async () => {
    await store?.close();
    await client?.close();
    await mongod?.stop();
  });

  const paths = (doc: Record<string, unknown>, prefix = ""): string[] =>
    Object.entries(doc).flatMap(([k, v]) =>
      v && typeof v === "object" && !Array.isArray(v) ? paths(v as Record<string, unknown>, `${prefix}${k}.`) : [`${prefix}${k}`],
    );

  it("a row written through the store has only _id and the zkpassport status", async () => {
    // Extra fields handed to the store are not written.
    await store.setZkPassport(OWNER.toUpperCase().replace("0X", "0x"), { ...ROW, name: "Maya Chen", nationality: "NLD" } as typeof ROW);
    const row = await client.db("agents").collection("agent-reputation").findOne({ _id: OWNER as never });
    expect(row).not.toBeNull();
    const allowed = ["_id", "zkpassport.verified", "zkpassport.verifiedAt", "zkpassport.idHash"];
    expect(paths(row as Record<string, unknown>).every((p) => allowed.includes(p))).toBe(true);
    expect(await store.zkPassportVerified([OWNER, OTHER])).toEqual(new Set([OWNER]));
  });

  it("re-verifying keeps other sources of the row", async () => {
    await client.db("agents").collection<EntityDocument>("agent-reputation").updateOne({ _id: OTHER }, { $set: { gitcoin: { score: "21.5" } } }, { upsert: true });
    await store.setZkPassport(OTHER, ROW);
    const row = await client.db("agents").collection<EntityDocument>("agent-reputation").findOne({ _id: OTHER });
    expect(row).toMatchObject({ gitcoin: { score: "21.5" }, zkpassport: ROW });
  });
});
