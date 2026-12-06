import { describe, expect, it } from "vitest";
import { concat, encodeAbiParameters, getAddress, keccak256, recoverAddress, toBytes, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { makeApp } from "../src/app.js";
import { validLabel } from "../src/claim.js";
import { loadConfig } from "../src/config.js";
import { loadReserved, parseReserved } from "../src/reserved.js";
import { MemoryEntityStore, type EntityDocument } from "../src/store.js";

const CCIP_KEY = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d" as Hex; // test-only (Anvil #1)
const CLAIM_KEY = "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a" as Hex; // test-only (Anvil #2)
const REGISTRAR = "0x5FbDB2315678afecb367f032d93F642f64180aa3";
const ALICE = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8";
const BOB = "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC";
const NOW = 1_800_000_000;

const U = { label: "universe", rootRecord: "", rootAddr: ALICE, nameSuffixes: ["ai.registry.test"], chainIds: [1] };
const DOCS: EntityDocument[] = [
  { _id: "minara-6888.ai.registry.test", _agentKey: "eip155:1:6888", name: "Minara AI", owner: ALICE.toLowerCase() },
  { _id: "looper.ai.registry.test", _agentKey: "eip155:8453:94084", name: "Looper on Base" },
  { _id: "plain.ai.registry.test", name: "A record that is not an agent" },
];

const app = (claim = true) =>
  makeApp({
    store: new MemoryEntityStore(DOCS),
    map: U,
    privateKey: CCIP_KEY,
    ttlSeconds: 3600,
    now: () => NOW,
    log: () => {},
    ...(claim ? { claim: { privateKey: CLAIM_KEY, registrar: REGISTRAR, chainId: 1, ttlSeconds: 900 } } : {}),
    reserved: parseReserved("# test\nuniswap\tdao\nlinkedin\tbrand\ngermany\tprotected\n"),
  });

const post = (body: unknown, a = app()) =>
  a.request("/claim/attest", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

/** The digest `UniverseRegistrar.claimDigest` computes, built by hand as `test_claimDigest_matchesEip712` does. */
function contractDigest(label: string, att: { agentId: string; agentChainId: number; claimer: string; nonce: string; deadline: number }): Hex {
  const domain = keccak256(
    encodeAbiParameters(
      [{ type: "bytes32" }, { type: "bytes32" }, { type: "bytes32" }, { type: "uint256" }, { type: "address" }],
      [
        keccak256(toBytes("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)")),
        keccak256(toBytes("UniverseRegistrar")),
        keccak256(toBytes("1")),
        1n,
        REGISTRAR,
      ],
    ),
  );
  const struct = keccak256(
    encodeAbiParameters(
      [{ type: "bytes32" }, { type: "bytes32" }, { type: "uint256" }, { type: "uint256" }, { type: "address" }, { type: "uint256" }, { type: "uint64" }],
      [
        keccak256(toBytes("Claim(string label,uint256 agentId,uint256 agentChainId,address claimer,uint256 nonce,uint64 deadline)")),
        keccak256(toBytes(label)),
        BigInt(att.agentId),
        BigInt(att.agentChainId),
        att.claimer as Hex,
        BigInt(att.nonce),
        BigInt(att.deadline),
      ],
    ),
  );
  return keccak256(concat(["0x1901", domain, struct]));
}

describe("POST /claim/attest", () => {
  it("signs a label the owner picks, in the registrar's EIP-712 layout, with the claim key", async () => {
    const res = await post({ label: "Luna-Trader", agentId: "56870", claimer: ALICE.toLowerCase() });
    expect(res.status).toBe(200);
    const { label, attestation } = (await res.json()) as { label: string; attestation: { agentId: string; agentChainId: number; claimer: string; nonce: string; deadline: number; signature: Hex } };
    expect(label).toBe("luna-trader");
    expect(attestation).toMatchObject({ agentId: "56870", agentChainId: 1, claimer: getAddress(ALICE), deadline: NOW + 900 });
    const signer = await recoverAddress({ hash: contractDigest(label, attestation), signature: attestation.signature });
    expect(signer).toBe(privateKeyToAccount(CLAIM_KEY).address);
  });

  it("gives each attestation a fresh nonce", async () => {
    const one = async () => ((await (await post({ label: "luna-trader", agentId: "1", claimer: ALICE })).json()) as { attestation: { nonce: string } }).attestation.nonce;
    expect(await one()).not.toBe(await one());
  });

  it("rents any label to the owner of agentId, another agent's index name included", async () => {
    expect((await post({ label: "minara-6888", agentId: "6888", claimer: ALICE })).status).toBe(200);
    expect((await post({ label: "minara-6888", agentId: "7", claimer: ALICE })).status).toBe(200);
    expect((await post({ label: "looper", agentId: "94084", claimer: ALICE })).status).toBe(200);
    expect((await post({ label: "plain", agentId: "7", claimer: ALICE })).status).toBe(200);
  });

  it("claims an agent's own name by label alone, for its owner only", async () => {
    const res = await post({ label: "minara-6888", claimer: ALICE });
    expect(res.status).toBe(200);
    const { label, attestation } = (await res.json()) as { label: string; attestation: { agentId: string; agentChainId: number; claimer: string; nonce: string; deadline: number; signature: Hex } };
    expect(attestation).toMatchObject({ agentId: "6888", agentChainId: 1, claimer: getAddress(ALICE) });
    expect(await recoverAddress({ hash: contractDigest(label, attestation), signature: attestation.signature })).toBe(privateKeyToAccount(CLAIM_KEY).address);
    // Not the owner in the index; no agent behind the name; an agent on another chain; a record that is not an agent.
    expect((await post({ label: "minara-6888", claimer: BOB })).status).toBe(403);
    expect((await post({ label: "nobody-here", claimer: ALICE })).status).toBe(404);
    expect((await post({ label: "looper", claimer: ALICE })).status).toBe(409);
    expect((await post({ label: "plain", claimer: ALICE })).status).toBe(404);
  });

  it("refuses reserved names, and says so before the claim", async () => {
    for (const [label, words] of [["uniswap", "DAO's own address"], ["linkedin", "DNS verification"], ["germany", "cannot be claimed"]] as const) {
      const res = await post({ label, agentId: "6888", claimer: ALICE });
      expect(res.status).toBe(409);
      expect(((await res.json()) as { message: string }).message).toContain(words);
    }
    expect(await (await app().request("/claim/reserved/LinkedIn")).json()).toMatchObject({ label: "linkedin", reserved: "brand" });
    expect(await (await app().request("/claim/reserved/minara")).json()).toMatchObject({ reserved: null, message: null });
  });

  it("ships a reserved list with brands, DAOs and protected names", () => {
    const list = loadReserved();
    expect(list.size).toBeGreaterThan(90_000);
    expect([list.get("linkedin"), list.get("uniswap"), list.get("germany"), list.get("ethglobal")]).toEqual(["brand", "dao", "protected", undefined]);
  });

  it("claims by the short name the site shows (`minara` for `minara-6888`)", async () => {
    const res = await post({ label: "minara", claimer: ALICE });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { attestation: { agentId: string } }).attestation.agentId).toBe("6888");
    expect((await post({ label: "minara", claimer: BOB })).status).toBe(403);
  });

  it("refuses what the registrar would refuse, and answers 503 until claims are open", async () => {
    for (const label of ["abcd", "-abcde", "abcde-", "ab_cde", "a".repeat(64)]) {
      expect((await post({ label, agentId: "1", claimer: ALICE })).status).toBe(400);
    }
    expect((await post({ label: "luna-trader", agentId: "x", claimer: ALICE })).status).toBe(400);
    expect((await post({ label: "luna-trader", agentId: "1", claimer: "0x12" })).status).toBe(400);
    expect((await post({ label: "luna-trader", agentId: "1", claimer: ALICE }, app(false))).status).toBe(503);
  });
});

describe("validLabel", () => {
  it("matches the registrar's rule", () => {
    expect(validLabel("abcde")).toBe(true);
    expect(validLabel("a".repeat(63))).toBe(true);
    expect(validLabel("a-b-c")).toBe(true);
    expect(validLabel("abcd")).toBe(false);
    expect(validLabel("Abcde")).toBe(false);
  });
});

describe("config for claims", () => {
  const base = { GATEWAY_V2_PRIVATE_KEY: CCIP_KEY, ENTITY_STORE_URL: "mongodb://x", ENTITY_STORE_DB: "d", POC_LABEL: "universe", POC_ROOT_ADDR: ALICE, ENTITY_NAME_SUFFIXES: "ai.registry.test" };

  it("is off without both settings, on with both, and refuses the CCIP-Read key", () => {
    expect(loadConfig(base).claim).toBeUndefined();
    expect(loadConfig({ ...base, ATTESTATION_SIGNER_PRIVATE_KEY: CLAIM_KEY, UNIVERSE_REGISTRAR: REGISTRAR.toLowerCase() }).claim).toMatchObject({ registrar: REGISTRAR, chainId: 1, ttlSeconds: 900 });
    expect(() => loadConfig({ ...base, UNIVERSE_REGISTRAR: REGISTRAR })).toThrow(/ATTESTATION_SIGNER_PRIVATE_KEY/);
    expect(() => loadConfig({ ...base, ATTESTATION_SIGNER_PRIVATE_KEY: CCIP_KEY, UNIVERSE_REGISTRAR: REGISTRAR })).toThrow(/CCIP-Read/);
  });
});
