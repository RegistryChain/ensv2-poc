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
  /** ETH address served as `addr` of `<label>.eth`, over the root record's own `addr`. */
  rootAddr?: string;
  /** Store suffixes a short name `<slug>.<label>.eth` is looked up under, first match wins (agents first). */
  nameSuffixes: readonly string[];
  /** `<slug>.<label>.eth` is served only for ERC-8004 agents on these chains (`ENTITY_CHAIN_IDS`); unset = any record. */
  chainIds?: readonly number[];
  /** DNS names imported into ENS (`ENS1 <resolver>` TXT) that serve the same records: `<slug>.<alias>` == `<slug>.<label>.eth`. */
  aliases?: readonly string[];
}

/** An alias name (`NAME_ALIASES`) -> the same name under `<label>.eth`; any other name unchanged (lower case). */
export function canonicalName(name: string, map: NameMap): string {
  const n = name.toLowerCase();
  for (const alias of map.aliases ?? []) {
    if (n === alias) return `${map.label}.eth`;
    if (n.endsWith(`.${alias}`)) return `${n.slice(0, -alias.length)}${map.label}.eth`;
  }
  return n;
}

/**
 * ENS name -> candidate record `_id`s in the entity store, in priority order; empty when the gateway does not
 * serve the name. `<label>.eth` -> [rootRecord]; `<slug>.<label>.eth` -> `<slug>.<suffix>` for each suffix.
 */
export function recordIdsFor(name: string, map: NameMap): string[] {
  const parent = `${map.label}.eth`;
  const n = name.toLowerCase();
  if (n === parent) return map.rootRecord ? [map.rootRecord] : [];
  if (n.endsWith(`.${parent}`)) {
    const slug = n.slice(0, -(parent.length + 1));
    return slug ? map.nameSuffixes.map((s) => `${slug}.${s}`) : [];
  }
  return [];
}

/** One or more dotted hostname labels, so a URL or free text ending in the suffix is not a name. */
const SLUG = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/;

/**
 * Record value -> how the gateway serves it: the inverse of `recordIdsFor`. A client of `<label>.eth` never
 * sees a store `_id`: rootRecord -> `<label>.eth`; `<slug>.<any nameSuffix>` -> `<slug>.<label>.eth`; any other
 * value (another suffix, an LEI, a URL) is returned unchanged. Presentation only; the store keeps its `_id`s.
 * Known limit: if the same slug exists under two suffixes, the short name resolves to the first one only.
 */
export function presentName(value: string, map: NameMap): string {
  const v = value.toLowerCase();
  if (map.rootRecord && v === map.rootRecord) return `${map.label}.eth`;
  for (const suffix of map.nameSuffixes) {
    if (!v.endsWith(`.${suffix}`)) continue;
    const slug = v.slice(0, -(suffix.length + 1));
    if (SLUG.test(slug)) return `${slug}.${map.label}.eth`;
  }
  return value;
}
