// Vendored from RegistryChain RC-MCP packages/schema/src/record/codec.ts (main, commit f0c0cba).
// Do not edit here: change the schema package and re-vendor. entity.schema.json is checked by SHA-256 in test/record.test.ts.
import {
  BRANCH_VALUE,
  FORBIDDEN_SEGMENTS,
  PARAMETERIZED_BASES,
  RESERVED_FIELDS,
  parseKey,
  visibleTo,
  type ParsedKey,
  type Visibility,
} from "./keys.js";
/** The stored document (EID-163 plan D1); the generated type lives in RC-MCP, a plain object is enough here. */
type EntityDocument = Record<string, unknown>;

/** Flat ENSIP-27 text records: key to string value, as a resolver serves them. */
export type EntityRecords = Record<string, string>;

/** A key or document shape the stored-document encoding (plan D1) cannot hold. */
export class RecordShapeError extends Error {
  constructor(
    readonly key: string,
    message: string,
  ) {
    super(`${key}: ${message}`);
    this.name = "RecordShapeError";
  }
}

export interface EncodeOptions {
  /** Which keys to emit: `"public"` (the default) leaves out the 16 private keys and the registrar-only `member-unit-class[i]`. */
  visibility?: "public" | "all" | readonly Visibility[];
}

const ALL_LEVELS: readonly Visibility[] = ["public", "private", "registrar"];
const levelsOf = (v: EncodeOptions["visibility"]): readonly Visibility[] =>
  v === undefined || v === "public" ? ["public"] : v === "all" ? ALL_LEVELS : v;
const RESERVED = new Set<string>(RESERVED_FIELDS);
type Node = string | null | Node[] | { [field: string]: Node };
type Segment = { field: string; index: false } | { field: number; index: true };

function parse(key: string): ParsedKey {
  const parsed = parseKey(key);
  if (!parsed)
    throw new RecordShapeError(key, "not declared in entity.schema.json");
  return parsed;
}

function segmentsOf(parsed: ParsedKey): Segment[] {
  const { key, labels, params, spec } = parsed;
  const first = labels[0]!;
  for (const segment of [...labels, ...params])
    if (FORBIDDEN_SEGMENTS.has(segment))
      throw new RecordShapeError(key, `"${segment}" cannot be a key segment`);
  if (first.startsWith("_") || RESERVED.has(first))
    throw new RecordShapeError(key, `"${first}" is a reserved document field`);
  for (let n = 1; n < labels.length; n++) {
    const prefix = parseKey(labels.slice(0, n).join("."));
    if (prefix?.spec.leafOnly)
      throw new RecordShapeError(key, `${prefix.key} is leaf-only`);
    if (PARAMETERIZED_BASES.has(labels.slice(0, n).join(".")))
      throw new RecordShapeError(
        key,
        `${labels.slice(0, n).join(".")} holds parameters, not labels`,
      );
  }
  return [
    ...labels.map((field): Segment => ({ field, index: false })),
    ...params.map((value, position): Segment => {
      if (spec.parameters[position]?.index)
        return { field: Number(value), index: true };
      if (value === BRANCH_VALUE)
        throw new RecordShapeError(key, `"${BRANCH_VALUE}" is reserved`);
      return { field: value, index: false };
    }),
  ];
}

const isObject = (n: unknown): n is { [field: string]: Node } =>
  typeof n === "object" && n !== null && !Array.isArray(n);
/** Reads a field only when the container owns it, never through the prototype chain. */
const own = (container: object, field: string | number): unknown =>
  Object.hasOwn(container, field)
    ? (container as Record<string | number, unknown>)[field]
    : undefined;

function place(
  doc: { [field: string]: Node },
  key: string,
  value: string,
  maxIndex: number,
) {
  const path = segmentsOf(parse(key));
  let node: Node[] | { [field: string]: Node } = doc;
  path.forEach((segment, depth) => {
    const last = depth === path.length - 1;
    const next = path[depth + 1];
    if (segment.index !== Array.isArray(node))
      throw new RecordShapeError(key, "conflicts with another key's shape");
    const container = node as Record<string | number, Node>;
    if (segment.index) {
      // a gap-free list of n items needs n records, so a larger index is never valid; do not pad up to it
      if (segment.field >= maxIndex)
        throw new RecordShapeError(key, "list index out of range");
      for (let n = (node as Node[]).length; n < segment.field; n++)
        (node as Node[]).push(null);
    }
    const current = own(container, segment.field) as Node | undefined;
    if (last) {
      if (isObject(current)) current[BRANCH_VALUE] = value;
      else if (current === undefined || current === null)
        container[segment.field] = value;
      else
        throw new RecordShapeError(key, "conflicts with another key's shape");
      return;
    }
    if (current === undefined || current === null) {
      node = (container[segment.field] = next!.index ? [] : {}) as typeof node;
    } else if (typeof current === "string") {
      if (next!.index)
        throw new RecordShapeError(key, "conflicts with another key's shape");
      node = container[segment.field] = { [BRANCH_VALUE]: current };
    } else node = current;
  });
}

/** Text records to the stored document (plan D1). Empty values are unset records and are skipped. */
export function decode(records: EntityRecords): EntityDocument {
  const id = records["id.entity"];
  if (!id) throw new RecordShapeError("id.entity", "is required");
  const doc: { [field: string]: Node } = { _id: id };
  const entries = Object.entries(records);
  for (const [key, value] of entries) {
    if (key === "id.entity" || value === "") continue;
    if (typeof value !== "string")
      throw new RecordShapeError(key, "value must be a string");
    place(doc, key, value, entries.length);
  }
  return doc as EntityDocument;
}

/** The stored document to flat text records. Internal `_` fields and the reserved ENS fields are not text records. */
export function encode(
  doc: EntityDocument,
  options: EncodeOptions = {},
): EntityRecords {
  const levels = levelsOf(options.visibility);
  const out: EntityRecords = {};
  const emit = (key: string, value: Node) => {
    if (typeof value !== "string")
      throw new RecordShapeError(key, "value must be a string");
    const parsed = parse(key);
    segmentsOf(parsed);
    if (visibleTo(parsed.spec, levels)) out[key] = value;
  };
  const params = (node: Node, base: string, path: string): void => {
    if (node === null) return;
    if (typeof node === "string") return emit(base + path, node);
    if (Array.isArray(node))
      return node.forEach((item, i) => params(item, base, `${path}[${i}]`));
    for (const [field, item] of Object.entries(node))
      if (field === BRANCH_VALUE) emit(base + path, item);
      else params(item, base, `${path}[${field}]`);
  };
  const labels = (node: Node, base: string): void => {
    if (PARAMETERIZED_BASES.has(base) && typeof node !== "string")
      return params(node, base, "");
    if (typeof node === "string" || node === null) return emit(base, node);
    if (Array.isArray(node))
      throw new RecordShapeError(base, "a list needs a parameterized key");
    for (const [field, item] of Object.entries(node)) {
      if (field === BRANCH_VALUE) emit(base, item);
      else labels(item, `${base}.${field}`);
    }
  };
  const id = (doc as { _id?: unknown })._id;
  if (typeof id !== "string" || !id)
    throw new RecordShapeError("id.entity", "the document needs an _id");
  if (visibleTo(parse("id.entity").spec, levels)) out["id.entity"] = id;
  for (const [field, node] of Object.entries(doc)) {
    if (field.startsWith("_") || RESERVED.has(field)) continue;
    labels(node as Node, field);
  }
  return out;
}

/** The value of one text key, as `text(node, key)` answers it: `""` when unset or not visible to the reader. */
export function text(
  doc: EntityDocument,
  key: string,
  options: EncodeOptions = {},
): string {
  const parsed = parseKey(key);
  if (!parsed || !visibleTo(parsed.spec, levelsOf(options.visibility)))
    return "";
  if (key === "id.entity") return String((doc as { _id?: unknown })._id ?? "");
  let path: Segment[];
  try {
    path = segmentsOf(parsed);
  } catch {
    return "";
  }
  let node: unknown = doc;
  for (const segment of path) {
    if (segment.index ? !Array.isArray(node) : !isObject(node)) return "";
    node = own(node as object, segment.field);
  }
  if (typeof node === "string") return node;
  const branch = isObject(node) ? own(node, BRANCH_VALUE) : undefined;
  if (typeof branch === "string") return branch;
  return "";
}
