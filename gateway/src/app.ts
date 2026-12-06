import { Hono } from "hono";
import { cors } from "hono/cors";
import { getAddress, isAddress, isHex, type Address, type Hex } from "viem";
import { agentSummary, onChains, type AgentSummary } from "./agents.js";
import { attest, ClaimRefused, type ClaimSigner } from "./claim.js";
import { recordIdsFor } from "./names.js";
import { answer, BadRequest } from "./resolve.js";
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
  const app = new Hono();

  app.use("*", cors({ origin: "*", allowMethods: ["GET", "POST", "OPTIONS"], allowHeaders: ["Content-Type"] }));

  app.get("/health", (c) => c.json({ ok: true, signer, name: `${deps.map.label}.eth` }));

  // Agents list for the universe.eth site: the agents the gateway resolves, public fields only.
  const chainIds = deps.map.chainIds?.length ? deps.map.chainIds : [1];
  const PAGE_SIZE = 24;
  const summaries = (docs: EntityDocument[]) =>
    docs.map((d) => agentSummary(d, deps.map)).filter((a): a is AgentSummary => a !== null);

  app.get("/agents", async (c) => {
    // A search for `<slug>.<label>.eth` looks up the slug.
    const q = (c.req.query("q") ?? "").trim().toLowerCase().slice(0, 100).replace(new RegExp(`\\.${deps.map.label}\\.eth$`), "");
    const owner = (c.req.query("owner") ?? "").trim();
    const page = Math.min(Math.max(Number.parseInt(c.req.query("page") ?? "0", 10) || 0, 0), 400);
    if (owner && !isAddress(owner, { strict: false })) return c.json({ message: "owner is not an address" }, 400);
    const owners = owner ? [...new Set([owner.toLowerCase(), getAddress(owner)])] : undefined;
    try {
      const docs = await deps.store.listAgents({ chainIds, q: q || undefined, owners, page, limit: PAGE_SIZE });
      c.header("Cache-Control", "public, max-age=60");
      return c.json({ agents: summaries(docs), page, pageSize: PAGE_SIZE, chainIds });
    } catch (e) {
      return fail(c, e);
    }
  });

  /** One agent by its ENS name, `<slug>.<label>.eth`. */
  app.get("/agents/:name", async (c) => {
    const name = c.req.param("name").trim().toLowerCase();
    const ids = name.endsWith(`.${deps.map.label}.eth`) ? recordIdsFor(name, deps.map) : [];
    try {
      const doc = ids.length ? await deps.store.getFirst(ids) : null;
      const agent = doc && onChains(doc, chainIds) ? agentSummary(doc, deps.map) : null;
      if (!agent) return c.json({ message: "no such agent" }, 404);
      c.header("Cache-Control", "public, max-age=60");
      return c.json(agent);
    } catch (e) {
      return fail(c, e);
    }
  });

  /** Attestation for `UniverseRegistrar.claim` / `renew`: body `{ label, agentId, claimer }`. */
  app.post("/claim/attest", async (c) => {
    if (!deps.claim) return c.json({ message: "claims are not open yet" }, 503);
    let body: Record<string, unknown>;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ message: "body must be JSON { label, agentId, claimer }" }, 400);
    }
    try {
      const out = await attest(body as { label: unknown; agentId: unknown; claimer: unknown }, { signer: deps.claim, store: deps.store, map: deps.map, now: now() });
      log({ msg: "attest", label: out.label, agentId: out.attestation.agentId, claimer: out.attestation.claimer });
      c.header("Cache-Control", "no-store");
      return c.json(out);
    } catch (e) {
      if (e instanceof ClaimRefused) return c.json({ message: e.message }, e.status);
      return fail(c, e);
    }
  });

  async function handle(sender: string, data: string) {
    if (!isAddress(sender, { strict: false })) throw new BadRequest("sender is not an address");
    if (!isHex(data) || data.length < 10) throw new BadRequest("data is not hex calldata");
    const request = data.toLowerCase() as Hex;
    const { name, result } = await answer(request, deps.store, deps.map);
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
