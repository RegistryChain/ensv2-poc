import type { Hex } from "viem";

/** Gateway settings; values come from the environment only (DigitalOcean app env), never from the repo. */
export interface Config {
  privateKey: Hex;
  storeUrl: string;
  storeDb: string;
  storeCollection: string;
  /** ENSv2 label of the PoC name: `<label>.eth`. */
  label: string;
  /** Record `_id` served for `<label>.eth` itself ("" when only `rootAddr` is set). */
  rootRecord: string;
  /** Optional ETH address served as `addr` of `<label>.eth` (`POC_ROOT_ADDR`). */
  rootAddr?: string;
  /** `<slug>.<label>.eth` is served from the first record `<slug>.<suffix>` that exists, suffixes in this order. */
  nameSuffixes: string[];
  /** Short names and `/agents` cover ERC-8004 agents on these chains only. */
  chainIds: number[];
  ttlSeconds: number;
  port: number;
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

/** Short names over ERC-8004 agents only for now (Kutaibah, EID-804, 2026-12-06); add suffixes to the list to serve more. */
export const DEFAULT_NAME_SUFFIXES = "ai.entity.id";

/** Ethereum mainnet agents only for now (Kutaibah, EID-805, 2026-12-06). */
export const DEFAULT_CHAIN_IDS = "1";

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const privateKey = required(env, "GATEWAY_V2_PRIVATE_KEY");
  if (!/^0x[0-9a-fA-F]{64}$/.test(privateKey)) throw new Error("GATEWAY_V2_PRIVATE_KEY must be a 0x-prefixed 32-byte hex key");
  if (env.ENTITY_NAME_SUFFIX) console.warn("ENTITY_NAME_SUFFIX is no longer read; use ENTITY_NAME_SUFFIXES (comma list)");
  const rootRecord = env.POC_ROOT_RECORD?.trim().toLowerCase() || "";
  const rootAddr = env.POC_ROOT_ADDR?.trim() || undefined;
  if (rootAddr && !/^0x[0-9a-fA-F]{40}$/.test(rootAddr)) throw new Error("POC_ROOT_ADDR must be a 0x-prefixed 20-byte address");
  if (!rootRecord && !rootAddr) throw new Error("POC_ROOT_RECORD or POC_ROOT_ADDR must be set");
  const chainIds = (env.ENTITY_CHAIN_IDS?.trim() || DEFAULT_CHAIN_IDS).split(",").map((s) => s.trim()).filter(Boolean).map(Number);
  if (!chainIds.every((id) => Number.isSafeInteger(id) && id > 0)) throw new Error("ENTITY_CHAIN_IDS must be a comma list of chain ids");
  const ttlSeconds = Number(env.SIGNATURE_TTL_SECONDS ?? 3600);
  if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0) throw new Error("SIGNATURE_TTL_SECONDS must be a positive integer");
  return {
    privateKey: privateKey as Hex,
    storeUrl: required(env, "ENTITY_STORE_URL"),
    storeDb: env.ENTITY_STORE_DB?.trim() || "EntityId",
    storeCollection: env.ENTITY_STORE_COLLECTION?.trim() || "entities",
    label: required(env, "POC_LABEL").toLowerCase(),
    rootRecord,
    rootAddr,
    nameSuffixes: (env.ENTITY_NAME_SUFFIXES?.trim() || DEFAULT_NAME_SUFFIXES)
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
    chainIds,
    ttlSeconds,
    port: Number(env.PORT ?? 8080),
  };
}
