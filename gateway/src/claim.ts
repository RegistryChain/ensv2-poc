import { randomBytes } from "node:crypto";
import { bytesToBigInt, getAddress, type Address, type Hex } from "viem";
import { signTypedData } from "viem/accounts";
import { agentKeyOf } from "./agents.js";
import { recordIdsFor, type NameMap } from "./names.js";
import { shortNameDoc } from "./short.js";
import { text } from "./record/codec.js";
import type { EntityStore } from "./store.js";

/**
 * Attestations for `UniverseRegistrar.claim` / `renew` (contracts/src/UniverseRegistrar.sol, docs/registrar.md):
 * the universe.eth gateway signer vouches that `claimer` may rent `<label>.universe.eth` for agent `agentId`.
 *
 * Two ways in:
 * - Claim (EID-811): `{ label, claimer }`. The agent is the one the index serves as `<label>.universe.eth`, and
 *   `claimer` must be its owner in the index, else 403. This is the directory's Claim button.
 * - Rent a clean name (Kutaibah, EID-809, 2026-12-06): `{ label, agentId, claimer }`. The owner picks any label the
 *   registrar accepts, except one that is already another agent's name in the index (agents first). The agent may be
 *   too new for the index, so ownership is left to the registrar.
 * Either way the registrar checks the rest on chain: the name is free, the nonce unused, and
 * `ownerOf(agentId) == claimer`. shortcut: only agents on the registrar's own chain are attested, so that on-chain
 * check always runs; agents on other chains would need an authoritative owner check here before they are enabled.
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
    readonly status: 400 | 403 | 404 | 409,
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
  input: { label: unknown; agentId?: unknown; claimer: unknown },
  deps: { signer: ClaimSigner; store: EntityStore; map: NameMap; now: number },
): Promise<{ label: string; attestation: Attestation }> {
  const label = String(input.label ?? "").trim().toLowerCase();
  if (!validLabel(label)) {
    throw new ClaimRefused("label must be 5 to 63 of a-z, 0-9 and -, with no hyphen at either end", 400);
  }
  const rawClaimer = String(input.claimer ?? "");
  if (!/^0x[0-9a-fA-F]{40}$/.test(rawClaimer)) throw new ClaimRefused("claimer must be an address", 400);
  const claimer = getAddress(rawClaimer);
  const name = `${label}.${deps.map.label}.eth`;
  // Same lookup as resolving: a short name like `ethglobal` stands for the agent stored as `ethglobal-56868`.
  const doc = (await deps.store.getFirst(recordIdsFor(name, deps.map))) ?? (await shortNameDoc(deps.store, label, deps.map));
  const holder = doc ? agentKeyOf(doc) : null;

  let agentId: string;
  if (input.agentId === undefined || input.agentId === null || input.agentId === "") {
    // Claim: the agent behind the name, and only by its owner.
    if (!doc || !holder) throw new ClaimRefused(`${name} is not an agent's name`, 404);
    if (holder.chainId !== deps.signer.chainId) throw new ClaimRefused(`${name} is an agent on chain ${holder.chainId}, not claimable yet`, 409);
    if (text(doc, "owner").toLowerCase() !== claimer.toLowerCase()) throw new ClaimRefused(`${claimer} does not own the agent behind ${name}`, 403);
    agentId = holder.agentId;
  } else {
    agentId = String(input.agentId);
    if (!/^\d{1,77}$/.test(agentId)) throw new ClaimRefused("agentId must be a number", 400);
    // Agents first: a label that is another agent's name in the index stays that agent's.
    if (holder && !(holder.chainId === deps.signer.chainId && holder.agentId === agentId)) {
      throw new ClaimRefused(`${name} is another agent's name`, 409);
    }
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
