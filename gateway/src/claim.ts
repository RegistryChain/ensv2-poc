import { randomBytes } from "node:crypto";
import { bytesToBigInt, getAddress, type Address, type Hex } from "viem";
import { signTypedData } from "viem/accounts";
import { agentKeyOf } from "./agents.js";
import { recordIdsFor, type NameMap } from "./names.js";
import type { EntityStore } from "./store.js";

/**
 * Attestations for `UniverseRegistrar.claim` / `renew` (contracts/src/UniverseRegistrar.sol, docs/registrar.md):
 * the universe.eth gateway signer vouches that `claimer` may rent `<label>.universe.eth` for agent `agentId`.
 *
 * Label rule (Kutaibah, EID-809, 2026-12-06): the owner picks any label the registrar accepts, except one that
 * is already another agent's name in the index (agents first). The registrar checks the rest on chain: the name
 * is free, the nonce unused, and `ownerOf(agentId) == claimer`. shortcut: ownership is left to the registrar
 * because only agents on the registrar's own chain are attested; agents on other chains need an owner check here.
 */
export interface ClaimSigner {
  privateKey: Hex;
  registrar: Address;
  /** Chain of the registrar, and the only chain whose agents are attested. */
  chainId: number;
  ttlSeconds: number;
}

export interface Attestation {
  agentId: string;
  agentChainId: number;
  claimer: Address;
  nonce: string;
  deadline: number;
  signature: Hex;
}

export class ClaimRefused extends Error {
  constructor(
    message: string,
    readonly status: 400 | 409,
  ) {
    super(message);
  }
}

/** The registrar's `validLabel`: `[a-z0-9-]`, 5 to 63 bytes, no hyphen at either end. */
export function validLabel(label: string): boolean {
  return /^[a-z0-9]([a-z0-9-]{3,61})[a-z0-9]$/.test(label);
}

export const CLAIM_TYPES = {
  Claim: [
    { name: "label", type: "string" },
    { name: "agentId", type: "uint256" },
    { name: "agentChainId", type: "uint256" },
    { name: "claimer", type: "address" },
    { name: "nonce", type: "uint256" },
    { name: "deadline", type: "uint64" },
  ],
} as const;

export const claimDomain = (signer: Pick<ClaimSigner, "registrar" | "chainId">) =>
  ({ name: "UniverseRegistrar", version: "1", chainId: signer.chainId, verifyingContract: signer.registrar }) as const;

export async function attest(
  input: { label: unknown; agentId: unknown; claimer: unknown },
  deps: { signer: ClaimSigner; store: EntityStore; map: NameMap; now: number },
): Promise<{ label: string; attestation: Attestation }> {
  const label = String(input.label ?? "").trim().toLowerCase();
  if (!validLabel(label)) {
    throw new ClaimRefused("label must be 5 to 63 of a-z, 0-9 and -, with no hyphen at either end", 400);
  }
  const agentId = String(input.agentId ?? "");
  if (!/^\d{1,77}$/.test(agentId)) throw new ClaimRefused("agentId must be a number", 400);
  const rawClaimer = String(input.claimer ?? "");
  if (!/^0x[0-9a-fA-F]{40}$/.test(rawClaimer)) throw new ClaimRefused("claimer must be an address", 400);
  const claimer = getAddress(rawClaimer);

  // Agents first: a label that is another agent's name in the index stays that agent's.
  const doc = await deps.store.getFirst(recordIdsFor(`${label}.${deps.map.label}.eth`, deps.map));
  const holder = doc ? agentKeyOf(doc) : null;
  if (holder && !(holder.chainId === deps.signer.chainId && holder.agentId === agentId)) {
    throw new ClaimRefused(`${label}.${deps.map.label}.eth is another agent's name`, 409);
  }

  const message = {
    label,
    agentId: BigInt(agentId),
    agentChainId: BigInt(deps.signer.chainId),
    claimer,
    nonce: bytesToBigInt(randomBytes(32)),
    deadline: BigInt(deps.now + deps.signer.ttlSeconds),
  };
  const signature = await signTypedData({
    privateKey: deps.signer.privateKey,
    domain: claimDomain(deps.signer),
    types: CLAIM_TYPES,
    primaryType: "Claim",
    message,
  });
  return {
    label,
    attestation: {
      agentId,
      agentChainId: deps.signer.chainId,
      claimer,
      nonce: message.nonce.toString(),
      deadline: Number(message.deadline),
      signature,
    },
  };
}
