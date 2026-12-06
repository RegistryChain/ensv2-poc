import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * Reserved `<label>.universe.eth` names (data/reserved.tsv, built by scripts/build-reserved.py from our name lists):
 * `dao` waits for a claim from the DAO's own address, `brand` for DNS verification of the brand's domain, both planned;
 * `protected` (countries, organisations, regulated words, system names) is never claimable.
 */
export type ReservedKind = "dao" | "brand" | "protected";
export type Reserved = ReadonlyMap<string, ReservedKind>;

const KINDS = new Set<string>(["dao", "brand", "protected"]);

export function parseReserved(text: string): Map<string, ReservedKind> {
  const out = new Map<string, ReservedKind>();
  for (const line of text.split("\n")) {
    if (!line || line.startsWith("#")) continue;
    const [label, kind] = line.split("\t");
    if (!label || !kind || !KINDS.has(kind)) throw new Error(`reserved.tsv: bad line "${line}"`);
    out.set(label, kind as ReservedKind);
  }
  return out;
}

/** The shipped list; throws when it is missing, so the gateway never starts with brands unprotected. */
export function loadReserved(): Map<string, ReservedKind> {
  // src/reserved.ts in dev and tests, dist/src/reserved.js when built.
  const file = ["../data/reserved.tsv", "../../data/reserved.tsv"].map((p) => fileURLToPath(new URL(p, import.meta.url))).find(existsSync);
  if (!file) throw new Error("data/reserved.tsv not found");
  return parseReserved(readFileSync(file, "utf8"));
}

export function reservedText(name: string, kind: ReservedKind): string {
  if (kind === "dao") return `${name} is reserved for its DAO: a claim from the DAO's own address is coming`;
  if (kind === "brand") return `${name} is reserved for the brand: a claim by DNS verification of its domain is coming`;
  return `${name} is reserved and cannot be claimed`;
}
