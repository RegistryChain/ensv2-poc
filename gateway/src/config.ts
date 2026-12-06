import { getAddress, type Hex } from "viem";
import type { ClaimSigner } from "./claim.js";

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
  /** Claim attestations for UniverseRegistrar; unset until the registrar is deployed. */
  claim?: ClaimSigner;
}

function required(env: NodeJS.ProcessEnv, name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

/** Ethereum mainnet agents only for now. */
export const DEFAULT_CHAIN_IDS = "1";

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const privateKey = required(env, "GATEWAY_V2_PRIVATE_KEY");
  if (!/^0x[0-9a-fA-F]{64}$/.test(privateKey)) throw new Error("GATEWAY_V2_PRIVATE_KEY must be a 0x-prefixed 32-byte hex key");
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
    storeDb: required(env, "ENTITY_STORE_DB"),
    storeCollection: env.ENTITY_STORE_COLLECTION?.trim() || "entities",
    label: required(env, "POC_LABEL").toLowerCase(),
    rootRecord,
    rootAddr,
    // Store `_id` suffixes that short names map to, first match wins; set in the deployment, not in the repo.
    nameSuffixes: required(env, "ENTITY_NAME_SUFFIXES")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
    chainIds,
    ttlSeconds,
    port: Number(env.PORT ?? 8080),
    claim: loadClaimSigner(env),
  };
}

/** `POST /claim/attest` is on only with both `ATTESTATION_SIGNER_PRIVATE_KEY` and `UNIVERSE_REGISTRAR`. */
function loadClaimSigner(env: NodeJS.ProcessEnv): ClaimSigner | undefined {
  const privateKey = env.ATTESTATION_SIGNER_PRIVATE_KEY?.trim();
  const registrar = env.UNIVERSE_REGISTRAR?.trim();
  if (!privateKey && !registrar) return undefined;
  if (!privateKey || !/^0x[0-9a-fA-F]{64}$/.test(privateKey)) {
    throw new Error("ATTESTATION_SIGNER_PRIVATE_KEY must be a 0x-prefixed 32-byte hex key when UNIVERSE_REGISTRAR is set");
  }
  if (privateKey.toLowerCase() === env.GATEWAY_V2_PRIVATE_KEY?.trim().toLowerCase()) {
    throw new Error("ATTESTATION_SIGNER_PRIVATE_KEY must not be the CCIP-Read key");
  }
  if (!registrar || !/^0x[0-9a-fA-F]{40}$/.test(registrar)) throw new Error("UNIVERSE_REGISTRAR must be a 0x-prefixed 20-byte address");
  const chainId = Number(env.UNIVERSE_REGISTRAR_CHAIN_ID ?? 1);
  const ttlSeconds = Number(env.ATTESTATION_TTL_SECONDS ?? 900);
  if (!Number.isSafeInteger(chainId) || chainId <= 0) throw new Error("UNIVERSE_REGISTRAR_CHAIN_ID must be a chain id");
  if (!Number.isInteger(ttlSeconds) || ttlSeconds <= 0) throw new Error("ATTESTATION_TTL_SECONDS must be a positive integer");
  // Any letter case is accepted; viem refuses a bad checksum at signing time.
  return { privateKey: privateKey as Hex, registrar: getAddress(registrar.toLowerCase()), chainId, ttlSeconds };
}
