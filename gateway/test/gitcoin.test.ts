import { MongoClient } from "mongodb";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { decodeAbiParameters, encodeFunctionData, namehash, toHex, type Hex } from "viem";
import { packetToBytes } from "viem/ens";
import { makeApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { fetchHumanPassportScore } from "../src/gitcoin.js";
import { ageInDays, formatScore, MemoryReputationStore, MongoReputationStore, type ReputationStore } from "../src/reputation.js";
import { answer, resolverAbi } from "../src/resolve.js";
import { MemoryEntityStore } from "../src/store.js";
import { fixtureDocs, MAP } from "./helpers.js";

const KEY = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d" as Hex; // test-only (Anvil #1)
const OWNER = "0x1111111111111111111111111111111111111111"; // owner of the acme-ops fixture
const OTHER = "0x3333333333333333333333333333333333333333";
const NOW = 1_796_558_400; // 2026-12-06
const HP = { apiKey: "test-key", scorerId: "1234" };

const dns = (name: string) => toHex(packetToBytes(name));
const textCall = (name: string, key: string) =>
  encodeFunctionData({ abi: resolverAbi, functionName: "text", args: [namehash(name), key] });
const resolveText = (name: string, key: string) =>
  encodeFunctionData({ abi: resolverAbi, functionName: "resolve", args: [dns(name), textCall(name, key)] });
const asString = (r: Hex) => decodeAbiParameters([{ type: "string" }], r)[0];

/** A Human Passport v2 score answer (shape from the Stamps API v2 reference), stamps included. */
const hpAnswer = (score: string, extra: Record<string, unknown> = {}) =>
  new Response(
    JSON.stringify({
      address: OWNER,
      score,
      passing_score: Number(score) >= 20,
      last_score_timestamp: "2026-12-06T10:00:00.000Z",
      expiration_timestamp: "2027-03-06T10:00:00.000Z",
      threshold: "20.00000",
      error: null,
      stamps: { "ETHDaysActive#50": { score: "0.50000", dedup: false, expiration_date: "2027-03-06T10:00:00.000Z" } },
      ...extra,
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );

describe("owner-reputation-gitcoin text record", () => {
  const store = new MemoryEntityStore(fixtureDocs());
  const score = async (reputation?: ReputationStore, opts: { now?: number; maxAgeDays?: number } = {}) =>
    asString((await answer(resolveText("acme-ops.uni.eth", "owner-reputation-gitcoin"), store, MAP, { reputation, now: NOW, log: () => {}, ...opts })).result);

  it("answers a fresh score, empty when absent, stale, or another wallet's", async () => {
    expect(await score(new MemoryReputationStore([{ _id: OWNER, gitcoin: { score: 25.5, fetchedAt: "2026-12-01" } }]))).toBe("25.5");
    expect(await score(new MemoryReputationStore([{ _id: OWNER, gitcoin: { score: 0, fetchedAt: "2026-12-06" } }]))).toBe("0");
    expect(await score(new MemoryReputationStore())).toBe("");
    expect(await score(new MemoryReputationStore([{ _id: OWNER, gitcoin: { score: 25.5, fetchedAt: "2026-11-05" } }]))).toBe(""); // 31 days
    expect(await score(new MemoryReputationStore([{ _id: OWNER, gitcoin: { score: 25.5, fetchedAt: "2026-11-06" } }]))).toBe("25.5"); // 30 days
    expect(await score(new MemoryReputationStore([{ _id: OWNER, gitcoin: { score: 25.5, fetchedAt: "2026-12-01" } }]), { maxAgeDays: 3 })).toBe("");
    expect(await score(new MemoryReputationStore([{ _id: OTHER, gitcoin: { score: 25.5, fetchedAt: "2026-12-06" } }]))).toBe("");
    expect(await score(new MemoryReputationStore([{ _id: OWNER, gitcoin: { score: 25.5, fetchedAt: "junk" } }]))).toBe("");
    expect(await score(undefined)).toBe("");
  });

  it("ignores a value stored in the agent index, and the zkPassport status is independent", async () => {
    const spoofed = new MemoryEntityStore(
      fixtureDocs().map((d) => (d._id === "acme-ops.ai.registry.test" ? { ...d, "owner-reputation-gitcoin": "99" } : d)),
    );
    const reputation = new MemoryReputationStore([{ _id: OWNER, zkpassport: { verified: true, verifiedAt: "2026-12-06", idHash: `0x${"ab".repeat(32)}` } }]);
    const out = await answer(resolveText("acme-ops.uni.eth", "owner-reputation-gitcoin"), spoofed, MAP, { reputation, now: NOW });
    expect(asString(out.result)).toBe("");
    const kyc = await answer(resolveText("acme-ops.uni.eth", "owner-kyc"), store, MAP, { reputation, now: NOW });
    expect(asString(kyc.result)).toBe("zkpassport");
  });

  it("a failing reputation store answers empty; the score is looked up only when asked for", async () => {
    const broken: ReputationStore = {
      zkPassportVerified: () => Promise.reject(new Error("not authorized")),
      setZkPassport: () => Promise.reject(new Error("not authorized")),
      gitcoinScores: () => Promise.reject(new Error("not authorized")),
      setGitcoin: () => Promise.reject(new Error("not authorized")),
    };
    expect(await score(broken)).toBe("");
    const reputation = new MemoryReputationStore([{ _id: OWNER, gitcoin: { score: 25.5, fetchedAt: "2026-12-06" } }]);
    const spy = vi.spyOn(reputation, "gitcoinScores");
    await answer(resolveText("acme-ops.uni.eth", "owner-kyc"), store, MAP, { reputation, now: NOW });
    expect(spy).not.toHaveBeenCalled();
  });

  it("formats and ages scores", () => {
    expect([formatScore(25.531), formatScore(25), formatScore(0.004), formatScore(-1), formatScore(Number.NaN)]).toEqual(["25.53", "25", "0", "", ""]);
    expect([ageInDays("2026-12-06", NOW), ageInDays("2026-11-06", NOW), ageInDays("2026-13-01", NOW)]).toEqual([0, 30, Number.POSITIVE_INFINITY]);
  });
});

describe("/agents with the owner's score", () => {
  it("ownerReputationGitcoin follows the stored score and its age", async () => {
    const reputation = new MemoryReputationStore();
    const app = makeApp({ store: new MemoryEntityStore(fixtureDocs()), map: MAP, privateKey: KEY, ttlSeconds: 3600, reputation, now: () => NOW, log: () => {} });
    const one = async () => ((await (await app.request("/agents/acme-ops.uni.eth")).json()) as { ownerReputationGitcoin: string }).ownerReputationGitcoin;
    const list = async () => ((await (await app.request("/agents")).json()) as { agents: { ensName: string; ownerReputationGitcoin: string }[] }).agents;
    expect(await one()).toBe("");
    await reputation.setGitcoin(OWNER, { score: 31.2, fetchedAt: "2026-12-06" });
    expect(await one()).toBe("31.2");
    // The agent page must show a score the owner just fetched: one agent is never cached, the list for a minute.
    expect((await app.request("/agents/acme-ops.uni.eth")).headers.get("cache-control")).toBe("no-store");
    expect((await app.request("/agents")).headers.get("cache-control")).toBe("public, max-age=60");
    expect((await list()).find((a) => a.ensName === "acme-ops.uni.eth")?.ownerReputationGitcoin).toBe("31.2");
    await reputation.setGitcoin(OWNER, { score: 31.2, fetchedAt: "2026-10-01" });
    expect(await one()).toBe("");
  });
});

describe("POST /reputation/gitcoin", () => {
  let reputation: MemoryReputationStore;
  let fetchFn: ReturnType<typeof vi.fn>;
  let app: ReturnType<typeof makeApp>;
  const post = (body: unknown, a = app) =>
    a.request("/reputation/gitcoin", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

  beforeEach(() => {
    reputation = new MemoryReputationStore();
    fetchFn = vi.fn();
    app = makeApp({
      store: new MemoryEntityStore(fixtureDocs()),
      map: MAP,
      privateKey: KEY,
      ttlSeconds: 3600,
      reputation,
      gitcoin: HP,
      fetch: fetchFn as unknown as typeof fetch,
      now: () => NOW,
      log: () => {},
    });
  });

  it("fetches the owner's score from Human Passport, upserts only score and day, then serves it", async () => {
    fetchFn.mockResolvedValue(hpAnswer("25.53120"));
    const res = await post({ wallet: OWNER });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ wallet: OWNER, ownerReputationGitcoin: "25.53", fetchedAt: "2026-12-06" });
    const [url, init] = fetchFn.mock.calls[0]!;
    expect(url).toBe("https://api.passport.xyz/v2/stamps/1234/score/0x1111111111111111111111111111111111111111");
    expect((init as RequestInit).headers).toMatchObject({ "X-API-KEY": "test-key" });
    expect(reputation.rows.get(OWNER)).toEqual({ _id: OWNER, gitcoin: { score: 25.53, fetchedAt: "2026-12-06" } });
    const served = await answer(resolveText("acme-ops.uni.eth", "owner-reputation-gitcoin"), new MemoryEntityStore(fixtureDocs()), MAP, { reputation, now: NOW });
    expect(asString(served.result)).toBe("25.53");
  });

  it("answers a score fetched today from the store, refetches an older one", async () => {
    await reputation.setGitcoin(OWNER, { score: 10, fetchedAt: "2026-12-06" });
    expect(await (await post({ wallet: OWNER })).json()).toMatchObject({ ownerReputationGitcoin: "10" });
    expect(fetchFn).not.toHaveBeenCalled();
    await reputation.setGitcoin(OWNER, { score: 10, fetchedAt: "2026-12-05" });
    fetchFn.mockResolvedValue(hpAnswer("12"));
    expect(await (await post({ wallet: OWNER })).json()).toMatchObject({ ownerReputationGitcoin: "12" });
    expect(fetchFn).toHaveBeenCalledTimes(1);
    // A 0 from today is fetched again: the owner may have just added stamps.
    await reputation.setGitcoin(OWNER, { score: 0, fetchedAt: "2026-12-06" });
    fetchFn.mockResolvedValue(hpAnswer("21.4"));
    expect(await (await post({ wallet: OWNER })).json()).toMatchObject({ ownerReputationGitcoin: "21.4" });
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it("keeps the zkPassport status of the row", async () => {
    const zk = { verified: true, verifiedAt: "2026-12-01", idHash: `0x${"ab".repeat(32)}` };
    await reputation.setZkPassport(OWNER, zk);
    fetchFn.mockResolvedValue(hpAnswer("3"));
    await post({ wallet: OWNER });
    expect(reputation.rows.get(OWNER)).toEqual({ _id: OWNER, zkpassport: zk, gitcoin: { score: 3, fetchedAt: "2026-12-06" } });
  });

  it("refuses a wallet that owns no agent, without calling Human Passport", async () => {
    const res = await post({ wallet: OTHER });
    expect(res.status).toBe(403);
    expect(fetchFn).not.toHaveBeenCalled();
    expect(reputation.rows.size).toBe(0);
  });

  it("stores nothing when Human Passport fails or gives no score", async () => {
    fetchFn.mockResolvedValueOnce(new Response("{}", { status: 401 }));
    expect((await post({ wallet: OWNER })).status).toBe(502);
    fetchFn.mockResolvedValueOnce(hpAnswer("", { score: null, error: "No stamps" }));
    const res = await post({ wallet: OWNER });
    expect(res.status).toBe(502);
    expect(((await res.json()) as { message: string }).message).toMatch(/No stamps/);
    fetchFn.mockRejectedValueOnce(new Error("timeout"));
    expect((await post({ wallet: OWNER })).status).toBe(502);
    expect(reputation.rows.size).toBe(0);
  });

  it("rejects malformed bodies; GET and POST answer 503 when the fetch is off", async () => {
    expect((await post({ wallet: "nope" })).status).toBe(400);
    expect((await app.request("/reputation/gitcoin", { method: "POST", body: "nope" })).status).toBe(400);
    expect(await (await app.request("/reputation/gitcoin")).json()).toEqual({ provider: "human-passport", maxAgeDays: 30 });
    const off = makeApp({ store: new MemoryEntityStore(fixtureDocs()), map: MAP, privateKey: KEY, ttlSeconds: 3600, reputation, log: () => {} });
    expect((await off.request("/reputation/gitcoin")).status).toBe(503);
    expect((await post({ wallet: OWNER }, off)).status).toBe(503);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("fetchHumanPassportScore reads score as a number and honours apiUrl", async () => {
    fetchFn.mockResolvedValue(hpAnswer("0.00000"));
    expect(await fetchHumanPassportScore(OWNER, { ...HP, apiUrl: "https://hp.example/" }, fetchFn as unknown as typeof fetch)).toBe(0);
    expect(fetchFn.mock.calls[0]![0]).toBe("https://hp.example/v2/stamps/1234/score/0x1111111111111111111111111111111111111111");
  });
});

describe("config", () => {
  const ENV = { GATEWAY_V2_PRIVATE_KEY: `0x${"11".repeat(32)}`, ENTITY_STORE_URL: "mongodb://reader@x/y", ENTITY_STORE_DB: "agents", ENTITY_NAME_SUFFIXES: "ai.registry.test", POC_LABEL: "universe", POC_ROOT_ADDR: OWNER };
  const W = { ...ENV, REPUTATION_STORE_URL: "mongodb://writer@x/y" };

  it("is off by default, 30 days max age; on with key and scorer id", () => {
    expect(loadConfig(ENV).gitcoin).toBeUndefined();
    expect(loadConfig(ENV).reputation.maxAgeDays).toBe(30);
    const on = loadConfig({ ...W, HUMAN_PASSPORT_API_KEY: " k ", HUMAN_PASSPORT_SCORER_ID: "1234", REPUTATION_MAX_AGE_DAYS: "7" });
    expect(on.gitcoin).toEqual({ apiKey: "k", scorerId: "1234" });
    expect(on.reputation.maxAgeDays).toBe(7);
  });

  it("refuses half settings, no write connection, and junk values", () => {
    expect(() => loadConfig({ ...W, HUMAN_PASSPORT_API_KEY: "k" })).toThrow(/set together/);
    expect(() => loadConfig({ ...W, HUMAN_PASSPORT_SCORER_ID: "1" })).toThrow(/set together/);
    expect(() => loadConfig({ ...ENV, HUMAN_PASSPORT_API_KEY: "k", HUMAN_PASSPORT_SCORER_ID: "1" })).toThrow(/REPUTATION_STORE_URL/);
    expect(() => loadConfig({ ...W, HUMAN_PASSPORT_API_KEY: "k", HUMAN_PASSPORT_SCORER_ID: "abc" })).toThrow(/scorer id/);
    expect(() => loadConfig({ ...ENV, REPUTATION_MAX_AGE_DAYS: "-1" })).toThrow(/REPUTATION_MAX_AGE_DAYS/);
  });
});

describe("agent-reputation rows still hold no personal data (mongodb-memory-server)", () => {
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

  it("a row fetched through the route has only _id, the zkPassport status and the score", async () => {
    const fetchFn = vi.fn().mockResolvedValue(hpAnswer("42.10000"));
    const app = makeApp({
      store: new MemoryEntityStore(fixtureDocs()),
      map: MAP,
      privateKey: KEY,
      ttlSeconds: 3600,
      reputation: store,
      gitcoin: HP,
      fetch: fetchFn as unknown as typeof fetch,
      now: () => NOW,
      log: () => {},
    });
    await store.setZkPassport(OWNER, { verified: true, verifiedAt: "2026-12-01", idHash: `0x${"ab".repeat(32)}` });
    // Extra fields handed to the store are not written either.
    await store.setGitcoin(OTHER, { score: 1, fetchedAt: "2026-12-06", stamps: { x: 1 }, address: OTHER } as never);
    const res = await app.request("/reputation/gitcoin", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: OWNER }) });
    expect(res.status).toBe(200);
    const allowed = ["_id", "zkpassport.verified", "zkpassport.verifiedAt", "zkpassport.idHash", "gitcoin.score", "gitcoin.fetchedAt"];
    const rows = await client.db("agents").collection("agent-reputation").find().toArray();
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(paths(row as Record<string, unknown>).every((p) => allowed.includes(p))).toBe(true);
    const owner = rows.find((r) => r._id === (OWNER as never))!;
    expect(owner).toMatchObject({ zkpassport: { verified: true }, gitcoin: { score: 42.1, fetchedAt: "2026-12-06" } });
    expect(await store.gitcoinScores([OWNER, OTHER, OWNER.toUpperCase().replace("0X", "0x")])).toEqual(
      new Map([
        [OWNER, { score: 42.1, fetchedAt: "2026-12-06" }],
        [OTHER, { score: 1, fetchedAt: "2026-12-06" }],
      ]),
    );
  });
});
