import { hexToBytes, type Hex } from "viem";

/** Decode a DNS wire-format name (ENSIP-10 `resolve(bytes name, …)`) to dotted text, lower case. */
export function dnsDecode(name: Hex): string {
  const bytes = hexToBytes(name);
  const labels: string[] = [];
  let i = 0;
  while (i < bytes.length) {
    const len = bytes[i]!;
    if (len === 0) {
      if (i !== bytes.length - 1) throw new Error("trailing bytes after the root label");
      return labels.join(".").toLowerCase();
    }
    if (i + 1 + len > bytes.length) throw new Error("label runs past the end of the name");
    labels.push(new TextDecoder().decode(bytes.subarray(i + 1, i + 1 + len)));
    i += 1 + len;
  }
  throw new Error("name is not terminated by the root label");
}

export interface NameMap {
  label: string;
  /** Record `_id` served for `<label>.eth` itself; empty when only `rootAddr` is served. */
  rootRecord: string;
  /** ETH address served as `addr` of `<label>.eth`, over the root record's own `addr` (EID-802, universe.eth). */
  rootAddr?: string;
  /**
   * Store suffixes a short name is looked up under, first match wins (agents first). `<suffix>` serves
   * `<slug>.<label>.eth`; `<zone>:<suffix>` serves `<slug>.<zone>.<label>.eth` instead, e.g. `ai:ai.entity.id`
   * maps `<slug>.ai.universe.eth` -> `<slug>.ai.entity.id` and nothing else.
   */
  nameSuffixes: readonly string[];
}

/** `<zone>:<suffix>` or a bare `<suffix>` (zone ""). */
function splitSuffix(entry: string): { zone: string; suffix: string } {
  const i = entry.indexOf(":");
  return i < 0 ? { zone: "", suffix: entry } : { zone: entry.slice(0, i), suffix: entry.slice(i + 1) };
}

/**
 * ENS name -> candidate record `_id`s in the entity store, in priority order; empty when the gateway does not
 * serve the name. `<label>.eth` -> [rootRecord]; `<slug>.[<zone>.]<label>.eth` -> `<slug>.<suffix>` for each entry.
 */
export function recordIdsFor(name: string, map: NameMap): string[] {
  const root = `${map.label}.eth`;
  const n = name.toLowerCase();
  if (n === root) return map.rootRecord ? [map.rootRecord] : [];
  const ids: string[] = [];
  for (const { zone, suffix } of map.nameSuffixes.map(splitSuffix)) {
    const parent = zone ? `${zone}.${root}` : root;
    if (!n.endsWith(`.${parent}`)) continue;
    const slug = n.slice(0, -(parent.length + 1));
    if (slug) ids.push(`${slug}.${suffix}`);
  }
  return ids;
}

/** One or more dotted name labels (Entity.ID name rule), so a URL or free text ending in the suffix is not a name. */
const SLUG = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/;

/**
 * Record value -> how the gateway serves it: the inverse of `recordIdsFor`. A client of `<label>.eth` never
 * sees a store `_id`: rootRecord -> `<label>.eth`; `<slug>.<any nameSuffix>` -> `<slug>.[<zone>.]<label>.eth`; any other
 * value (another suffix, an LEI, a URL) is returned unchanged. Presentation only; the store keeps its `_id`s.
 * Known limit: if the same slug exists under two suffixes, the short name resolves to the first one only.
 */
export function presentName(value: string, map: NameMap): string {
  const v = value.toLowerCase();
  if (map.rootRecord && v === map.rootRecord) return `${map.label}.eth`;
  for (const { zone, suffix } of map.nameSuffixes.map(splitSuffix)) {
    if (!v.endsWith(`.${suffix}`)) continue;
    const slug = v.slice(0, -(suffix.length + 1));
    if (SLUG.test(slug)) return zone ? `${slug}.${zone}.${map.label}.eth` : `${slug}.${map.label}.eth`;
  }
  return value;
}
