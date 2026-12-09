import { MongoClient } from "mongodb";
import { MongoMemoryServer } from "mongodb-memory-server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { decodeAbiParameters, encodeFunctionData, namehash, toHex, type Hex } from "viem";
import { packetToBytes } from "viem/ens";
import { makeApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { answer, resolverAbi } from "../src/resolve.js";
import { MemoryEntityStore, MongoEntityStore, type EntityDocument } from "../src/store.js";

const KEY = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d" as Hex; // test-only (Anvil #1)
const OWNER = "0x52908400098527886E0F7030069857D2E4169EE7";

// Mainnet only: agents on other chains, and records that are not agents, are not served.
const U = { label: "universe", rootRecord: "", rootAddr: OWNER, nameSuffixes: ["ai.registry.test"], chainIds: [1] };
const DOCS: EntityDocument[] = [
  { _id: "minara-6888.ai.registry.test", _agentKey: "eip155:1:6888", name: "Minara AI", owner: OWNER.toLowerCase(), avatar: "https://x.example/m.png", addr: { "60": OWNER.toLowerCase() } },
  { _id: "registrar-31853.ai.registry.test", _agentKey: "eip155:1:31853", name: "Registrar", owner: OWNER, avatar: "ipfs://x", description: "Registers agents" },
  { _id: "looper-base-94084.ai.registry.test", _agentKey: "eip155:8453:94084", name: "Looper", owner: OWNER.toLowerCase() },
  { _id: "form-only.ai.registry.test", name: "Form only (no ERC-8004 key)" },
  { _id: "acme.public.registry.test", name: "Acme" },
];

const dns = (name: string) => toHex(packetToBytes(name));
const textCall = (key: string) => encodeFunctionData({ abi: resolverAbi, functionName: "text", args: [namehash("x"), key] });
const resolve = (name: string, key: string) =>
  encodeFunctionData({ abi: resolverAbi, functionName: "resolve", args: [dns(name), textCall(key)] });
const asString = (r: Hex) => decodeAbiParameters([{ type: "string" }], r)[0];

describe("name resolution, mainnet only", () => {
  const store = new MemoryEntityStore(DOCS);
  const name = async (n: string) => asString((await answer(resolve(n, "name"), store, U)).result);

  it("<slug>.universe.eth answers a mainnet agent", async () => {
    expect(await name("minara-6888.universe.eth")).toBe("Minara AI");
    expect(await name("minara.universe.eth")).toBe("Minara AI");
  });

  it("a DNS alias (NAME_ALIASES) answers the same agents as <label>.eth", async () => {
    const aliased = { ...U, aliases: ["openagent.ing"] };
    const viaAlias = async (n: string) => asString((await answer(resolve(n, "name"), store, aliased)).result);
    expect(await viaAlias("minara-6888.openagent.ing")).toBe("Minara AI");
    expect(await viaAlias("Minara.OpenAgent.ing")).toBe("Minara AI");
    expect(await viaAlias("looper-base-94084.openagent.ing")).toBe("");
    expect(await viaAlias("minara-6888.notopenagent.ing")).toBe("");
    expect(await name("minara-6888.openagent.ing")).toBe(""); // no alias configured
  });

  it("an agent on another chain, or a record without an ERC-8004 key, resolves empty", async () => {
    expect(await name("looper-base-94084.universe.eth")).toBe("");
    expect(await name("form-only.universe.eth")).toBe("");
  });

  it("without chainIds every record is served, as before", async () => {
    const all = { ...U, chainIds: undefined };
    expect(asString((await answer(resolve("looper-base-94084.universe.eth", "name"), store, all)).result)).toBe("Looper");
  });
});

describe("config ENTITY_CHAIN_IDS", () => {
  const ENV = { GATEWAY_V2_PRIVATE_KEY: `0x${"11".repeat(32)}`, ENTITY_STORE_URL: "mongodb://x/y", ENTITY_STORE_DB: "agents", ENTITY_NAME_SUFFIXES: "ai.registry.test", POC_LABEL: "universe", POC_ROOT_ADDR: OWNER };

  it("defaults to mainnet, takes a comma list, rejects junk", () => {
    expect(loadConfig(ENV).chainIds).toEqual([1]);
    expect(loadConfig({ ...ENV, ENTITY_CHAIN_IDS: "1, 8453" }).chainIds).toEqual([1, 8453]);
    expect(() => loadConfig({ ...ENV, ENTITY_CHAIN_IDS: "1,base" })).toThrow(/ENTITY_CHAIN_IDS/);
  });
});

for (const kind of ["memory", "mongo"] as const) {
  describe(`/agents (${kind} store)`, () => {
    let mongod: MongoMemoryServer | undefined;
    let mongo: MongoEntityStore | undefined;
    let app: ReturnType<typeof makeApp>;

    beforeAll(async () => {
      let store: MemoryEntityStore | MongoEntityStore = new MemoryEntityStore(DOCS);
      if (kind === "mongo") {
        mongod = await MongoMemoryServer.create();
        const client = new MongoClient(mongod.getUri());
        const entities = client.db("agents").collection<EntityDocument>("entities");
        await entities.insertMany(DOCS);
        await entities.createIndex({ _agentKey: 1 }, { name: "agent_key", unique: true, partialFilterExpression: { _agentKey: { $exists: true } } });
        await client.close();
        store = mongo = MongoEntityStore.connect(mongod.getUri(), "agents", "entities");
      }
      app = makeApp({ store, map: U, privateKey: KEY, ttlSeconds: 3600, log: () => {} });
    }, 120_000);

    afterAll(async () => {
      await mongo?.close();
      await mongod?.stop();
    });

    const list = async (query = "") => {
      const res = await app.request(`/agents${query}`);
      expect(res.status).toBe(200);
      return ((await res.json()) as { agents: { ensName: string }[] }).agents.map((a) => a.ensName);
    };

    it("lists mainnet agents only, public fields, named <slug>.universe.eth, no store id", async () => {
      expect(await list()).toEqual(["minara.universe.eth", "registrar.universe.eth"]);
      const body = (await (await app.request("/agents")).json()) as { agents: Record<string, unknown>[] };
      expect(body.agents[0]).toEqual({
        name: "Minara AI",
        ensName: "minara.universe.eth",
        owner: OWNER.toLowerCase(),
        chainId: 1,
        agentId: "6888",
        image: "https://x.example/m.png",
        description: "",
        ownerKyc: "",
        ownerReputationGitcoin: "",
      });
      expect(body.agents[1]!.image).toBe("");
    });

    it("searches by name or id start, filters by owner in either case", async () => {
      expect(await list("?q=minara")).toEqual(["minara.universe.eth"]);
      expect(await list("?q=minara-6888.universe.eth")).toEqual(["minara.universe.eth"]);
      expect(await list("?q=REGISTRAR-3")).toEqual(["registrar.universe.eth"]);
      expect(await list("?q=looper")).toEqual([]);
      expect(await list("?q=.*")).toEqual([]);
      expect(await list(`?owner=${OWNER.toLowerCase()}`)).toEqual(["minara.universe.eth", "registrar.universe.eth"]);
      expect(await list("?owner=0x1111111111111111111111111111111111111111")).toEqual([]);
      expect((await app.request("/agents?owner=nope")).status).toBe(400);
    });

    it("?count=1 adds the total for the same filter, and only then", async () => {
      const total = async (qs: string) => ((await (await app.request(`/agents${qs}`)).json()) as { total?: number }).total;
      expect(await total("?count=1")).toBe(2);
      expect(await total("?count=1&rich=1")).toBe(1);
      expect(await total("?count=1&q=looper")).toBe(0);
      expect(await total("")).toBeUndefined();
    });

    it("?rich=1 keeps only agents with an https image", async () => {
      expect(await list("?rich=1")).toEqual(["minara.universe.eth"]);
      expect(await list("?rich=1&q=registrar")).toEqual([]);
    });

    it("/agents/<name> by ENS name only; store ids and other chains are 404", async () => {
      const one = async (n: string) => app.request(`/agents/${n}`);
      expect(((await (await one("minara-6888.universe.eth")).json()) as { agentId: string }).agentId).toBe("6888");
      expect((await one("registrar-31853.universe.eth")).status).toBe(200);
      expect(((await (await one("minara.universe.eth")).json()) as { agentId: string }).agentId).toBe("6888");
      expect((await one("registrar-31853.ai.registry.test")).status).toBe(404);
      expect((await one("looper-base-94084.universe.eth")).status).toBe(404);
      expect((await one("acme.public.registry.test")).status).toBe(404);
      expect((await one("nobody.universe.eth")).status).toBe(404);
    });
  });
}
