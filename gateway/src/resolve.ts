import {
  decodeFunctionData,
  encodeAbiParameters,
  getAddress,
  isAddress,
  isHex,
  namehash,
  parseAbi,
  zeroAddress,
  type Hex,
} from "viem";
import { onChains } from "./agents.js";
import { shortNameDoc } from "./short.js";
import { text } from "./record/codec.js";
import { parseKey } from "./record/keys.js";
import { canonicalName, dnsDecode, presentName, recordIdsFor, type NameMap } from "./names.js";
import { freshGitcoinScores, verifiedOwners, type ReputationStore } from "./reputation.js";
import type { EntityDocument, EntityStore } from "./store.js";

export const resolverAbi = parseAbi([
  "function resolve(bytes name, bytes data) view returns (bytes)",
  "function addr(bytes32 node) view returns (address)",
  "function addr(bytes32 node, uint256 coinType) view returns (bytes)",
  "function text(bytes32 node, string key) view returns (string)",
  "function contenthash(bytes32 node) view returns (bytes)",
  "function multicall(bytes[] data) returns (bytes[] results)",
]);

/** A request the gateway cannot answer (unknown selector, malformed calldata): HTTP 400. */
export class BadRequest extends Error {}

const ETH_COIN_TYPE = 60n;

/** Text keys whose value is a record name, served through `presentName` as a `<label>.eth` name. */
const NAME_KEYS = new Set(["id.entity", "member-entity-id[i]", "relationship-end-node-id[i]"]);

function servedText(doc: EntityDocument, key: string, map: NameMap): string {
  const value = text(doc, key);
  const spec = parseKey(key)?.spec.key;
  return value && spec && NAME_KEYS.has(spec) ? presentName(value, map) : value;
}

/** `addr` is stored as `{ "<coinType>": "0x…" }` (8004-sync agent-entity.ts addrOf; coin type 60 = ETH). */
function storedAddr(doc: EntityDocument | null, coinType: bigint): Hex | null {
  const map = doc?.addr;
  if (!map || typeof map !== "object") return null;
  const value = (map as Record<string, unknown>)[coinType.toString()];
  return typeof value === "string" && isHex(value) && value.length > 2 ? (value.toLowerCase() as Hex) : null;
}

function storedContenthash(doc: EntityDocument | null): Hex {
  const value = doc?.contenthash;
  return typeof value === "string" && isHex(value) ? (value.toLowerCase() as Hex) : "0x";
}

/** ABI-encoded return value of one profile call against one record (null record = every value empty). */
export function answerProfile(call: Hex, doc: EntityDocument | null, map: NameMap): Hex {
  let decoded;
  try {
    decoded = decodeFunctionData({ abi: resolverAbi, data: call });
  } catch {
    throw new BadRequest(`unsupported or malformed call ${call.slice(0, 10)}`);
  }
  switch (decoded.functionName) {
    case "addr": {
      if (decoded.args.length === 1) {
        const a = storedAddr(doc, ETH_COIN_TYPE);
        return encodeAbiParameters([{ type: "address" }], [a && isAddress(a) ? getAddress(a) : zeroAddress]);
      }
      const [, coinType] = decoded.args;
      return encodeAbiParameters([{ type: "bytes" }], [storedAddr(doc, coinType) ?? "0x"]);
    }
    case "text": {
      const [, key] = decoded.args;
      return encodeAbiParameters([{ type: "string" }], [doc ? servedText(doc, key, map) : ""]);
    }
    case "contenthash":
      return encodeAbiParameters([{ type: "bytes" }], [storedContenthash(doc)]);
    case "multicall": {
      const [calls] = decoded.args;
      const results = calls.map((c) => {
        try {
          return answerProfile(c, doc, map);
        } catch (e) {
          if (e instanceof BadRequest) return "0x" as Hex;
          throw e;
        }
      });
      return encodeAbiParameters([{ type: "bytes[]" }], [results]);
    }
    default:
      throw new BadRequest(`unsupported call ${decoded.functionName}`);
  }
}

/**
 * The record served for `<label>.eth`: the root record, with `addr` (coin 60) replaced by `rootAddr` when set.
 * With only `rootAddr`, a record holding just that address (every text empty).
 */
export async function rootDoc(store: EntityStore, map: NameMap): Promise<EntityDocument | null> {
  const doc = map.rootRecord ? await store.get(map.rootRecord) : null;
  if (!map.rootAddr) return doc;
  const addr = { ...((doc?.addr as Record<string, unknown> | undefined) ?? {}), "60": map.rootAddr.toLowerCase() };
  return { ...(doc ?? { _id: "" }), addr };
}

/** Text key of the owner's KYC label: `zkpassport` when the agent's `owner` passed zkPassport, else `""`. */
export const OWNER_KYC = "owner-kyc";

/** Text key of the owner's Human Passport score: the stored score when no older than `maxAgeDays`, else `""`. */
export const OWNER_REPUTATION_GITCOIN = "owner-reputation-gitcoin";

/** Default for `REPUTATION_MAX_AGE_DAYS`. */
export const REPUTATION_MAX_AGE_DAYS = 30;

/** Text keys a profile call asks for: `text`, also inside `multicall`. */
function textKeys(call: Hex): string[] {
  try {
    const decoded = decodeFunctionData({ abi: resolverAbi, data: call });
    if (decoded.functionName === "text") return [decoded.args[1]];
    if (decoded.functionName === "multicall") return decoded.args[0].flatMap(textKeys);
  } catch {
    // answerProfile reports malformed calls
  }
  return [];
}

export interface AnswerOptions {
  reputation?: ReputationStore;
  /** Seconds since epoch, for the age of a stored score; default the clock. */
  now?: number;
  /** A Gitcoin score older than this answers `""` (`REPUTATION_MAX_AGE_DAYS`). */
  maxAgeDays?: number;
  log?: (line: Record<string, unknown>) => void;
}

/**
 * `owner-kyc` and `owner-reputation-gitcoin` come from the reputation store only, never from the agent index (a
 * stored value is replaced): overlaid on a copy of the record, each looked up only when the call asks for it.
 */
async function withOwnerReputation(doc: EntityDocument | null, call: Hex, options: AnswerOptions): Promise<EntityDocument | null> {
  if (!doc) return doc;
  const keys = textKeys(call);
  const kyc = keys.includes(OWNER_KYC);
  const gitcoin = keys.includes(OWNER_REPUTATION_GITCOIN);
  if (!kyc && !gitcoin) return doc;
  const owner = typeof doc.owner === "string" ? doc.owner.toLowerCase() : "";
  const out: EntityDocument = { ...doc };
  if (kyc) {
    const verified = owner ? (await verifiedOwners(options.reputation, [owner], options.log)).has(owner) : false;
    out[OWNER_KYC] = verified ? "zkpassport" : "";
  }
  if (gitcoin) {
    const opts = { now: options.now ?? Math.floor(Date.now() / 1000), maxAgeDays: options.maxAgeDays ?? REPUTATION_MAX_AGE_DAYS };
    out[OWNER_REPUTATION_GITCOIN] = owner ? ((await freshGitcoinScores(options.reputation, [owner], opts, options.log)).get(owner) ?? "") : "";
  }
  return out;
}

/**
 * Answer the exact calldata from an OffchainLookup: `resolve(name, data)` (ENSIP-10) or a bare legacy
 * getter (`addr`, `text`, `contenthash`) for clients without ENSIP-10. A bare getter only carries a node,
 * so it is answered for `<label>.eth` itself and empty for anything else.
 */
export async function answer(
  request: Hex,
  store: EntityStore,
  map: NameMap,
  options: AnswerOptions = {},
): Promise<{ name: string | null; result: Hex }> {
  let decoded;
  try {
    decoded = decodeFunctionData({ abi: resolverAbi, data: request });
  } catch {
    throw new BadRequest(`unsupported or malformed call ${request.slice(0, 10)}`);
  }
  if (decoded.functionName === "resolve") {
    const [dnsName, inner] = decoded.args;
    let name: string;
    try {
      // shortcut: record names inside answers stay presented under <label>.eth; present them under the alias if clients need it.
      name = canonicalName(dnsDecode(dnsName), map);
    } catch (e) {
      throw new BadRequest(`bad DNS-encoded name: ${(e as Error).message}`);
    }
    let doc: EntityDocument | null;
    if (name === `${map.label}.eth`) doc = await rootDoc(store, map);
    else {
      const ids = recordIdsFor(name, map);
      doc = ids.length ? await store.getFirst(ids) : null;
      // `jeff-zyfai.universe.eth`: the short name of the first agent the index named `jeff-zyfai-<id>`.
      if (!doc && ids.length) doc = await shortNameDoc(store, name.slice(0, -(map.label.length + 5)), map);
      // Agents on another chain resolve empty, as if they were not in the store (mainnet only for now).
      if (doc && !onChains(doc, map.chainIds)) doc = null;
    }
    return { name, result: answerProfile(inner, await withOwnerReputation(doc, inner, options), map) };
  }
  if (decoded.functionName === "multicall") throw new BadRequest("multicall must be wrapped in resolve(name, data)");
  const node = decoded.args[0];
  const root = `${map.label}.eth`;
  const doc = node === namehash(root) ? await rootDoc(store, map) : null;
  return { name: doc ? root : null, result: answerProfile(request, await withOwnerReputation(doc, request, options), map) };
}

