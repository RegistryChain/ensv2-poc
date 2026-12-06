import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { cors } from "hono/cors";
import { getAddress, isAddress, isHex, type Address, type Hex } from "viem";
import { agentSummary, onChains, type AgentSummary } from "./agents.js";
import { attest, ClaimRefused, type ClaimSigner } from "./claim.js";
import { GitcoinRefused, refreshGitcoin, type HumanPassportSettings } from "./gitcoin.js";
import { KycRefused, verifyZkPassport, type ZkPassportSettings } from "./kyc.js";
import { recordIdsFor } from "./names.js";
import { reservedText, type Reserved } from "./reserved.js";
import { baseOf, shortHolders, shortNameDoc } from "./short.js";
import { formatScore, freshGitcoinScores, verifiedOwners, type ReputationStore } from "./reputation.js";
import { answer, BadRequest, REPUTATION_MAX_AGE_DAYS } from "./resolve.js";
import { signResponse, signerAddress } from "./signer.js";
import type { NameMap } from "./names.js";
import type { EntityDocument, EntityStore } from "./store.js";

export interface AppDeps {
  store: EntityStore;
  map: NameMap;
  privateKey: Hex;
  ttlSeconds: number;
  /** Claim attestations for UniverseRegistrar; `POST /claim/attest` answers 503 without it. */
  claim?: ClaimSigner;
  /** Owner reputation (`agent-reputation`): the `owner-kyc` label is empty without it. */
  reputation?: ReputationStore;
  /** zkPassport verification; `POST /kyc/zkpassport` answers 503 without it (or without `reputation`). */
  zkpassport?: ZkPassportSettings;
  /** Human Passport score fetch; `POST /reputation/gitcoin` answers 503 without it (or without `reputation`). */
  gitcoin?: HumanPassportSettings;
  /** A Gitcoin score older than this many days is served as `""` (default 30). */
  reputationMaxAgeDays?: number;
  /** Injectable for tests (the Human Passport API). */
  fetch?: typeof fetch;
  /** Reserved labels (data/reserved.tsv): never attested. */
  reserved?: Reserved;
  /** Seconds since epoch; injectable for tests. */
  now?: () => number;
  log?: (line: Record<string, unknown>) => void;
}

/**
 * EIP-3668 gateway. URL template in the resolver: `<base>/{sender}/{data}.json` (GET); clients may also
 * POST `{ sender, data }` to `<base>/`. Both answer `{ "data": abi.encode(result, expires, sig) }`.
 */
export function makeApp(deps: AppDeps) {
  const now = deps.now ?? (() => Math.floor(Date.now() / 1000));
  const log = deps.log ?? ((line) => console.log(JSON.stringify(line)));
  const signer = signerAddress(deps.privateKey);
  const maxAgeDays = deps.reputationMaxAgeDays ?? REPUTATION_MAX_AGE_DAYS;
  const app = new Hono();

  app.use("*", cors({ origin: "*", allowMethods: ["GET", "POST", "OPTIONS"], allowHeaders: ["Content-Type"] }));

  app.get("/health", (c) => c.json({ ok: true, signer, name: `${deps.map.label}.eth` }));

  // Agents list for the universe.eth site: the agents the gateway resolves, public fields only.
  const chainIds = deps.map.chainIds?.length ? deps.map.chainIds : [1];
  const PAGE_SIZE = 24;
  /** Public summaries, with the owner's KYC label and fresh Gitcoin score, each from one lookup for the page. */
  const summaries = async (docs: EntityDocument[]) => {
    const agents = docs.map((d) => agentSummary(d, deps.map)).filter((a): a is AgentSummary => a !== null);
    const owners = agents.map((a) => a.owner);
    const [verified, scores] = await Promise.all([
      verifiedOwners(deps.reputation, owners, log),
      freshGitcoinScores(deps.reputation, owners, { now: now(), maxAgeDays }, log),
    ]);
    // Short names: an agent that holds `<base>.<label>.eth` is listed under it.
    const parent = `.${deps.map.label}.eth`;
    const bases = agents.map((a) => baseOf(a.ensName.slice(0, -parent.length), a.agentId));
    const holders = await shortHolders(deps.store, bases.filter((b): b is string => b !== null), deps.map).catch(() => new Map<string, string>());
    const idOf = new Map(docs.map((d) => [agentSummary(d, deps.map)?.ensName, d._id]));
    return agents.map((a, i): AgentSummary => {
      const owner = a.owner.toLowerCase();
      const base = bases[i];
      if (base && holders.get(base) === idOf.get(a.ensName)) a = { ...a, ensName: `${base}${parent}` };
      return { ...a, ownerKyc: verified.has(owner) ? "zkpassport" : "", ownerReputationGitcoin: scores.get(owner) ?? "" };
    });
  };

  app.get("/agents", async (c) => {
    // A search for `<slug>.<label>.eth` looks up the slug.
    const q = (c.req.query("q") ?? "").trim().toLowerCase().slice(0, 100).replace(new RegExp(`\\.${deps.map.label}\\.eth$`), "");
    const owner = (c.req.query("owner") ?? "").trim();
    const page = Math.min(Math.max(Number.parseInt(c.req.query("page") ?? "0", 10) || 0, 0), 400);
    if (owner && !isAddress(owner, { strict: false })) return c.json({ message: "owner is not an address" }, 400);
    const owners = owner ? [...new Set([owner.toLowerCase(), getAddress(owner)])] : undefined;
    try {
      const rich = c.req.query("rich") === "1";
      const query = { chainIds, q: q || undefined, owners, rich, page, limit: PAGE_SIZE };
      // `?count=1` adds the total for the same filter (a count, so only on request); the list itself stops at page 400.
      const [docs, total] = await Promise.all([deps.store.listAgents(query), c.req.query("count") === "1" ? deps.store.countAgents(query) : undefined]);
      c.header("Cache-Control", "public, max-age=60");
      return c.json({ agents: await summaries(docs), page, pageSize: PAGE_SIZE, chainIds, ...(total === undefined ? {} : { total }) });
    } catch (e) {
      return fail(c, e);
    }
  });

  /** One agent by its ENS name, `<slug>.<label>.eth`. */
  app.get("/agents/:name", async (c) => {
    const name = c.req.param("name").trim().toLowerCase();
    const ids = name.endsWith(`.${deps.map.label}.eth`) ? recordIdsFor(name, deps.map) : [];
    try {
      const doc = ids.length
        ? ((await deps.store.getFirst(ids)) ?? (await shortNameDoc(deps.store, name.slice(0, -(deps.map.label.length + 5)), deps.map)))
        : null;
      const [agent] = doc && onChains(doc, chainIds) ? await summaries([doc]) : [];
      if (!agent) return c.json({ message: "no such agent" }, 404);
      // Not cached: the agent page must show a badge or score the owner just added, to every visitor.
      c.header("Cache-Control", "no-store");
      return c.json(agent);
    } catch (e) {
      return fail(c, e);
    }
  });

  /** Whether `<label>.universe.eth` is reserved: `{ label, reserved: "dao" | "brand" | "protected" | null, message }`. */
  app.get("/claim/reserved/:label", (c) => {
    const label = c.req.param("label").trim().toLowerCase();
    const kind = deps.reserved?.get(label) ?? null;
    c.header("Cache-Control", "public, max-age=3600");
    return c.json({ label, reserved: kind, message: kind ? reservedText(`${label}.${deps.map.label}.eth`, kind) : null });
  });

  /** Attestation for `UniverseRegistrar.claim` / `renew`: body `{ label, claimer }` (Claim) or `{ label, agentId, claimer }` (rent). */
  app.post("/claim/attest", async (c) => {
    if (!deps.claim) return c.json({ message: "claims are not open yet" }, 503);
    let body: Record<string, unknown>;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ message: "body must be JSON { label, claimer } or { label, agentId, claimer }" }, 400);
    }
    try {
      const out = await attest(body as { label: unknown; agentId?: unknown; claimer: unknown }, { signer: deps.claim, store: deps.store, map: deps.map, now: now(), reserved: deps.reserved });
      log({ msg: "attest", label: out.label, agentId: out.attestation.agentId, claimer: out.attestation.claimer });
      c.header("Cache-Control", "no-store");
      return c.json(out);
    } catch (e) {
      if (e instanceof ClaimRefused) return c.json({ message: e.message }, e.status);
      return fail(c, e);
    }
  });

  /** The zkPassport settings the site's verify button must use, so its proofs match `POST /kyc/zkpassport`. */
  app.get("/kyc/zkpassport", (c) => {
    if (!deps.zkpassport || !deps.reputation) return c.json({ message: "zkPassport verification is off" }, 503);
    const { domain, domains = [domain], scope, devMode } = deps.zkpassport;
    return c.json({ domain, domains, scope, devMode, uniqueIdentifierType: "non-salted" });
  });

  /** Verify an owner's zkPassport proof and record the wallet as verified: body `{ wallet, proofs, queryResult, domain? }`. */
  app.post(
    "/kyc/zkpassport",
    bodyLimit({ maxSize: 4 * 1024 * 1024, onError: (c) => c.json({ message: "body too large" }, 413) }),
    async (c) => {
      if (!deps.zkpassport || !deps.reputation) return c.json({ message: "zkPassport verification is off" }, 503);
      let body: unknown;
      try {
        body = await c.req.json();
      } catch {
        return c.json({ message: "body must be JSON { wallet, proofs, queryResult }" }, 400);
      }
      try {
        const out = await verifyZkPassport(body, { settings: deps.zkpassport, store: deps.reputation, now: now() });
        log({ msg: "kyc", source: "zkpassport", wallet: out.wallet });
        c.header("Cache-Control", "no-store");
        return c.json({ wallet: out.wallet, ownerKyc: "zkpassport", verifiedAt: out.status.verifiedAt });
      } catch (e) {
        if (e instanceof KycRefused) return c.json({ message: e.message }, e.status);
        return fail(c, e);
      }
    },
  );

  /** Whether the owner's score can be fetched, and how long a score is served. */
  app.get("/reputation/gitcoin", (c) => {
    if (!deps.gitcoin || !deps.reputation) return c.json({ message: "the Human Passport score is off" }, 503);
    return c.json({ provider: "human-passport", maxAgeDays });
  });

  /** Fetch the Human Passport score of an agent owner's wallet and store it: body `{ wallet }`. */
  app.post("/reputation/gitcoin", async (c) => {
    if (!deps.gitcoin || !deps.reputation) return c.json({ message: "the Human Passport score is off" }, 503);
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ message: "body must be JSON { wallet }" }, 400);
    }
    try {
      const out = await refreshGitcoin(body, { settings: deps.gitcoin, reputation: deps.reputation, store: deps.store, chainIds, now: now(), fetchFn: deps.fetch });
      log({ msg: "reputation", source: "gitcoin", wallet: out.wallet, cached: out.cached });
      c.header("Cache-Control", "no-store");
      return c.json({ wallet: out.wallet, ownerReputationGitcoin: formatScore(out.score.score), fetchedAt: out.score.fetchedAt });
    } catch (e) {
      if (e instanceof GitcoinRefused) return c.json({ message: e.message }, e.status);
      return fail(c, e);
    }
  });

  async function handle(sender: string, data: string) {
    if (!isAddress(sender, { strict: false })) throw new BadRequest("sender is not an address");
    if (!isHex(data) || data.length < 10) throw new BadRequest("data is not hex calldata");
    const request = data.toLowerCase() as Hex;
    const { name, result } = await answer(request, deps.store, deps.map, { reputation: deps.reputation, now: now(), maxAgeDays, log });
    const expires = BigInt(now() + deps.ttlSeconds);
    const signed = await signResponse({ privateKey: deps.privateKey, sender: sender as Address, request, result, expires });
    log({ msg: "answer", sender, selector: request.slice(0, 10), name });
    return signed;
  }

  function fail(c: { json: (b: unknown, s: 400 | 500) => Response }, e: unknown) {
    if (e instanceof BadRequest) return c.json({ message: e.message }, 400);
    log({ msg: "error", error: (e as Error).message });
    return c.json({ message: "internal error" }, 500);
  }

  app.get("/:sender/:file", async (c) => {
    const data = c.req.param("file").replace(/\.json$/, "");
    try {
      return c.json({ data: await handle(c.req.param("sender"), data) });
    } catch (e) {
      return fail(c, e);
    }
  });

  app.post("/", async (c) => {
    let body: { sender?: unknown; data?: unknown };
    try {
      body = await c.req.json();
    } catch {
      return c.json({ message: "body must be JSON { sender, data }" }, 400);
    }
    try {
      return c.json({ data: await handle(String(body.sender ?? ""), String(body.data ?? "")) });
    } catch (e) {
      return fail(c, e);
    }
  });

  return app;
}
