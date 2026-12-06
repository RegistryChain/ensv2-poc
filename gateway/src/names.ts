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
  rootRecord: string;
  nameSuffix: string;
}

/**
 * ENS name -> record `_id` in the entity store, or null when the gateway does not serve the name.
 * `<label>.eth` -> rootRecord; `<slug>.<label>.eth` -> `<slug>.<nameSuffix>` (wildcard subnames).
 */
export function recordIdFor(name: string, map: NameMap): string | null {
  const parent = `${map.label}.eth`;
  const n = name.toLowerCase();
  if (n === parent) return map.rootRecord;
  if (n.endsWith(`.${parent}`)) {
    const slug = n.slice(0, -(parent.length + 1));
    return slug ? `${slug}.${map.nameSuffix}` : null;
  }
  return null;
}

/** One or more dotted name labels (Entity.ID name rule), so a URL or free text ending in the suffix is not a name. */
const SLUG = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*$/;

/**
 * Record value -> how the gateway serves it: the inverse of `recordIdFor`. A client of `<label>.eth` never
 * sees a store `_id`: rootRecord -> `<label>.eth`; `<slug>.<nameSuffix>` -> `<slug>.<label>.eth`; any other
 * value (another suffix, an LEI, a URL) is returned unchanged. Presentation only; the store keeps its `_id`s.
 */
export function presentName(value: string, map: NameMap): string {
  const v = value.toLowerCase();
  if (v === map.rootRecord) return `${map.label}.eth`;
  if (v.endsWith(`.${map.nameSuffix}`)) {
    const slug = v.slice(0, -(map.nameSuffix.length + 1));
    if (SLUG.test(slug)) return `${slug}.${map.label}.eth`;
  }
  return value;
}
