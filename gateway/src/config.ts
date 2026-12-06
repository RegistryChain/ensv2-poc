import type { Hex } from "viem";

/** Gateway settings; values come from the environment only (DigitalOcean app env), never from the repo. */
export interface Config {
  privateKey: Hex;
  storeUrl: string;
  storeDb: string;
  storeCollection: string;
  /** ENSv2 label of the PoC name: `<label>.eth`. */
  label: string;
  /** Record `_id` served for `<label>.eth` itself. */
  rootRecord: string;
  /** `<slug>.<label>.eth` is served from the first record `<slug>.<suffix>` that exists, suffixes in this order. */
  nameSuffixes: string[];
  ttlSeconds: number;
  port: number;
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

/** Short names, agents first (Kutaibah, EID-799, 2026-12-06): ERC-8004 agents, then companies, then DAOs. */
export const DEFAULT_NAME_SUFFIXES = "ai.entity.id,public.entity.id,dao.entity.id";

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const privateKey = required(env, "GATEWAY_V2_PRIVATE_KEY");
  if (!/^0x[0-9a-fA-F]{64}$/.test(privateKey)) throw new Error("GATEWAY_V2_PRIVATE_KEY must be a 0x-prefixed 32-byte hex key");
  if (env.ENTITY_NAME_SUFFIX) console.warn("ENTITY_NAME_SUFFIX is no longer read; use ENTITY_NAME_SUFFIXES (comma list)");
  const ttlSeconds = Number(env.SIGNATURE_TTL_SECONDS ?? 3600);
  if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0) throw new Error("SIGNATURE_TTL_SECONDS must be a positive integer");
  return {
    privateKey: privateKey as Hex,
    storeUrl: required(env, "ENTITY_STORE_URL"),
    storeDb: env.ENTITY_STORE_DB?.trim() || "EntityId",
    storeCollection: env.ENTITY_STORE_COLLECTION?.trim() || "entities",
    label: required(env, "POC_LABEL").toLowerCase(),
    rootRecord: required(env, "POC_ROOT_RECORD").toLowerCase(),
    nameSuffixes: (env.ENTITY_NAME_SUFFIXES?.trim() || DEFAULT_NAME_SUFFIXES)
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
    ttlSeconds,
    port: Number(env.PORT ?? 8080),
  };
}
