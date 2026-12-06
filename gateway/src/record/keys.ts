// Vendored from RegistryChain RC-MCP packages/schema/src/record/keys.ts (main, commit f0c0cba).
// Do not edit here: change the schema package and re-vendor. entity.schema.json is checked by SHA-256 in test/record.test.ts.
import schemaJson from "./entity.schema.json" with { type: "json" };

export type Visibility = "public" | "private" | "registrar";
export type EntityKind = "company" | "super-entity" | "agent" | "dao";
export type ParameterType = "array" | "map";

/** One JSON Schema entry of entity.schema.json, with the ENSIP-27 and Entity.ID annotations it carries. */
export interface KeyDefinition {
  type: "string";
  description: string;
  pattern?: string;
  format?: string;
  enum?: string[];
  examples?: string[];
  recordType?: "data";
  parameterType?: ParameterType;
  "x-key"?: string;
  "x-parameterTypes"?: ParameterType[];
  "x-index-of"?: string;
  "x-visibility": string;
  "x-kinds": EntityKind[];
  "x-source"?: string;
  "x-leaf-only"?: boolean;
  /** On a list anchor: the most items the list may hold (its last array parameter runs 0 to n-1). */
  "x-max-items"?: number;
  "x-pattern-if"?: { key: string; equals: string; pattern: string };
  [annotation: `x-${string}`]: unknown;
}

export interface EntityJsonSchema {
  $schema: string;
  $id: string;
  title: string;
  description: string;
  type: "object";
  required: string[];
  properties: Record<string, KeyDefinition>;
  patternProperties: Record<string, KeyDefinition>;
  "x-folded": { key: string; why: string }[];
  [annotation: string]: unknown;
}

/** entity.schema.json 1.1.0-draft, the one contract for Entity.ID records. */
export const entitySchema = schemaJson as unknown as EntityJsonSchema;
export const ENTITY_SCHEMA_ID = entitySchema.$id;
export const ENTITY_SCHEMA_VERSION = ENTITY_SCHEMA_ID.split("/").pop()!;
/** Entity.ID names are hostnames (EID-315): every label 1 to 63 of [a-z0-9-], no hyphen at either end. */
export const ENTITY_ID_PATTERN = new RegExp(
  entitySchema.properties["id.entity"]!.pattern!,
);
/** Stored-document fields that are ENS records but not text keys. */
export const RESERVED_FIELDS = [
  "addr",
  "contenthash",
  "pubkey",
  "abi",
] as const;
/** Key of a branch node's own value in the stored document (`com.github` next to `com.github.dev`). */
export const BRANCH_VALUE = "_";
/** Labels and parameters that would reach `Object.prototype` in a JavaScript object; never a key segment. */
export const FORBIDDEN_SEGMENTS: ReadonlySet<string> = new Set([
  "__proto__",
  "constructor",
  "prototype",
]);

export interface KeyParameter {
  /** Placeholder name: `i`, `j`, or the name inside `<…>` such as `protocol`. */
  name: string;
  type: ParameterType;
  /** True for a numeric position (`[i]`, `[j]`), stored as an array; false for a named key, stored as an object. */
  index: boolean;
  /** The allowed values when the placeholder lists them (`<a|b>`). */
  values?: string[];
}

export interface KeySpec {
  /** The key as the schema names it: `name`, `id.entity.status`, `other-name[i]`, `agent-endpoint[<protocol>]`, or `<service>`. */
  key: string;
  /** The key without its parameters; empty for the service-key pattern. */
  base: string;
  /** True for the ENSIP-5 reverse-domain service-key pattern (`com.github`, `com.github.dev`). */
  service: boolean;
  /** Matches every concrete key of this spec. */
  pattern: RegExp;
  parameters: KeyParameter[];
  /** For an item field, the list key that anchors it (`x-index-of`). */
  anchor: string | null;
  /** True when the key is a list's anchor: its last array parameter must have no gaps. */
  isAnchor: boolean;
  /** For a list anchor with `x-max-items`: the most items the list may hold. */
  maxItems?: number;
  visibility: Visibility;
  /** The full `x-visibility` text, when it says more than the level. */
  visibilityNote?: string;
  kinds: EntityKind[];
  recordType: "text" | "data";
  /** True for a dotted key that never has children (indexed by readers). */
  leafOnly: boolean;
  description: string;
  source?: string;
  definition: KeyDefinition;
}

function visibilityOf(note: string): Visibility {
  const level = note.split(/\s/)[0];
  if (level === "public" || level === "private" || level === "registrar")
    return level;
  throw new Error(`entity.schema.json: unknown x-visibility "${note}"`);
}

function parametersOf(xKey: string, definition: KeyDefinition): KeyParameter[] {
  const names = [...xKey.matchAll(/\[([^\]]+)\]/g)].map((m) => m[1]!);
  const types = definition["x-parameterTypes"] ?? [definition.parameterType!];
  return names.map((raw, position) => {
    const index = raw === "i" || raw === "j";
    const name = index ? raw : raw.replace(/^<|>$/g, "");
    const values = name.includes("|") ? name.split("|") : undefined;
    return {
      name: values ? "value" : name,
      type: types[position] ?? "map",
      index,
      ...(values ? { values } : {}),
    };
  });
}

function specOf(
  name: string,
  definition: KeyDefinition,
  pattern: RegExp,
): KeySpec {
  const service = !definition["x-key"] && name.startsWith("^");
  const key = service ? "<service>" : (definition["x-key"] ?? name);
  const parameters = service ? [] : parametersOf(key, definition);
  const note = definition["x-visibility"];
  const visibility = visibilityOf(note);
  return {
    key,
    base: service ? "" : key.split("[")[0]!,
    service,
    pattern,
    parameters,
    anchor: definition["x-index-of"] ?? null,
    isAnchor: parameters.at(-1)?.type === "array",
    ...(typeof definition["x-max-items"] === "number"
      ? { maxItems: definition["x-max-items"] }
      : {}),
    visibility,
    ...(note !== visibility ? { visibilityNote: note } : {}),
    kinds: definition["x-kinds"],
    recordType: definition.recordType === "data" ? "data" : "text",
    leafOnly: definition["x-leaf-only"] === true,
    description: definition.description,
    ...(definition["x-source"] ? { source: definition["x-source"] } : {}),
    definition,
  };
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const PLAIN = Object.entries(entitySchema.properties).map(([name, d]) =>
  specOf(name, d, new RegExp(`^${escape(name)}$`)),
);
const PATTERNED = Object.entries(entitySchema.patternProperties).map(
  ([rx, d]) => specOf(rx, d, new RegExp(rx)),
);
const ALL: readonly KeySpec[] = Object.freeze([...PLAIN, ...PATTERNED]);
const BY_NAME = new Map(PLAIN.map((s) => [s.key, s]));
const PARAMETERIZED = PATTERNED.filter((s) => !s.service);
const SERVICE = PATTERNED.find((s) => s.service)!;
const BY_X_KEY = new Map(ALL.map((s) => [s.key, s]));
/** Bases of parameterized keys: below them, the stored document holds parameters, not dotted labels. */
export const PARAMETERIZED_BASES: ReadonlySet<string> = new Set(
  PARAMETERIZED.map((s) => s.base),
);

/** Every key of the schema (231): 110 plain keys and 121 pattern keys, that is 120 parameterized keys and the service-key pattern. */
export function keys(): readonly KeySpec[] {
  return ALL;
}

/** The spec of a key as the schema names it (`other-name[i]`, `id.entity.status`, `<service>`). */
export function keySpec(schemaKey: string): KeySpec | undefined {
  return BY_X_KEY.get(schemaKey);
}

export interface ParsedKey {
  /** The concrete key, such as `member-role[1][0]`. */
  key: string;
  spec: KeySpec;
  /** Dotted labels of the key's base: `["id", "entity", "status"]`, `["member-role"]`. */
  labels: string[];
  /** The concrete parameter values, in order: `["1", "0"]`. */
  params: string[];
}

const SHAPE = /^([a-z0-9-]+(?:\.[a-z0-9-]+)*)((?:\[[^[\]]+\])*)$/;

const parsedCache = new Map<string, ParsedKey | null>();

/** Finds the schema entry of a concrete text key; undefined for a key the schema does not declare. */
export function parseKey(key: string): ParsedKey | undefined {
  let parsed = parsedCache.get(key);
  if (parsed === undefined) {
    if (parsedCache.size >= 100_000) parsedCache.clear();
    parsedCache.set(key, (parsed = parseUncached(key) ?? null));
  }
  return parsed ?? undefined;
}

function parseUncached(key: string): ParsedKey | undefined {
  const shape = SHAPE.exec(key);
  if (!shape) return undefined;
  const base = shape[1]!;
  const params = [...shape[2]!.matchAll(/\[([^\]]+)\]/g)].map((m) => m[1]!);
  const spec =
    params.length === 0
      ? (BY_NAME.get(key) ?? (SERVICE.pattern.test(key) ? SERVICE : undefined))
      : PARAMETERIZED.find((s) => s.pattern.test(key));
  if (!spec) return undefined;
  return Object.freeze({ key, spec, labels: base.split("."), params });
}

/** True when a reader with the given levels may see the key. */
export function visibleTo(spec: KeySpec, levels: readonly Visibility[]) {
  return levels.includes(spec.visibility);
}
