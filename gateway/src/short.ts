import { agentKeyOf, onChains } from "./agents.js";
import type { NameMap } from "./names.js";
import type { EntityDocument, EntityStore } from "./store.js";

/**
 * Short agent names: `jeff-zyfai.universe.eth` for the agent the index named `jeff-zyfai-9750`. Many agents share a
 * name, so the first registered (lowest agentId on a served chain) holds the short name; the rest keep `-<agentId>`.
 * A slug that is a record of its own is never shortened onto. Both forms keep resolving.
 * shortcut: first-come rule computed live from the store; replace with claimed names once the registrar is live.
 */

/** `jeff-zyfai` for slug `jeff-zyfai-9750` of agent 9750; null when the slug does not end in its own agentId. */
export function baseOf(slug: string, agentId: string): string | null {
  const tail = `-${agentId}`;
  if (!slug.endsWith(tail)) return null;
  const base = slug.slice(0, -tail.length);
  // `agent` is the index's fallback for unnamed agents: thousands share it, none gets it.
  return base && base !== "agent" && !base.includes(".") ? base : null;
}

/** base -> `_id` of the agent holding the short name, for each base that has one. */
export async function shortHolders(store: EntityStore, bases: readonly string[], map: NameMap): Promise<Map<string, string>> {
  const wanted = [...new Set(bases)].filter(Boolean);
  const out = new Map<string, string>();
  const suffix = map.nameSuffixes[0];
  if (!wanted.length || !suffix) return out;
  const [docs, taken] = await Promise.all([
    store.numberedAgents(wanted, suffix),
    store.existingIds(wanted.flatMap((b) => map.nameSuffixes.map((s) => `${b}.${s}`))),
  ]);
  const best = new Map<string, { id: string; n: bigint }>();
  for (const doc of docs) {
    const key = agentKeyOf(doc);
    if (!key || !onChains(doc, map.chainIds)) continue;
    const base = baseOf(doc._id.slice(0, -(suffix.length + 1)), key.agentId);
    if (!base || !wanted.includes(base)) continue;
    const n = BigInt(key.agentId);
    const cur = best.get(base);
    if (!cur || n < cur.n) best.set(base, { id: doc._id, n });
  }
  const takenBases = new Set(taken.map((id) => id.slice(0, id.indexOf("."))));
  for (const [base, { id }] of best) if (!takenBases.has(base)) out.set(base, id);
  return out;
}

/** The agent record a short name stands for, or null. */
export async function shortNameDoc(store: EntityStore, slug: string, map: NameMap): Promise<EntityDocument | null> {
  if (!slug || slug.includes(".")) return null;
  const id = (await shortHolders(store, [slug], map)).get(slug);
  return id ? store.get(id) : null;
}
