import { text } from "./record/codec.js";
import { presentName, type NameMap } from "./names.js";
import type { EntityDocument } from "./store.js";

/**
 * ERC-8004 agents in the store carry `_agentKey` = `eip155:<chainId>:<agentId>` (8004-sync agent writer, unique
 * index `agent_key`). The chain of an agent is read from it, so the list and name resolution agree.
 */
export function agentKeyOf(doc: EntityDocument): { chainId: number; agentId: string } | null {
  const match = /^eip155:(\d+):(\d+)$/.exec(String(doc._agentKey ?? ""));
  return match ? { chainId: Number(match[1]), agentId: match[2]! } : null;
}

/** Is the record an agent on one of `chainIds`? Without a chain list every record passes. */
export function onChains(doc: EntityDocument, chainIds: readonly number[] | undefined): boolean {
  if (!chainIds?.length) return true;
  const key = agentKeyOf(doc);
  return key !== null && chainIds.includes(key.chainId);
}

/** `_agentKey` prefixes of the served chains, for an index range on `agent_key`. */
export function agentKeyPrefixes(chainIds: readonly number[]): RegExp[] {
  return chainIds.map((id) => new RegExp(`^eip155:${id}:`));
}

/** One agent as `/agents` serves it: public fields only, named the way the gateway resolves it. */
export interface AgentSummary {
  name: string;
  /** `<slug>.<label>.eth`; the store `_id` is never served. */
  ensName: string;
  owner: string;
  chainId: number;
  agentId: string;
  image: string;
  description: string;
  /** `zkpassport` when the owner wallet passed zkPassport (the `owner-kyc` text record), else `""`. */
  ownerKyc: "zkpassport" | "";
  /** The owner's Human Passport score when fresh (the `owner-reputation-gitcoin` text record), else `""`. */
  ownerReputationGitcoin: string;
}

export function agentSummary(doc: EntityDocument, map: NameMap): AgentSummary | null {
  const key = agentKeyOf(doc);
  if (!key) return null;
  const ensName = presentName(doc._id, map);
  if (ensName === doc._id) return null;
  const avatar = text(doc, "avatar");
  return {
    name: text(doc, "name") || ensName,
    ensName,
    owner: text(doc, "owner"),
    chainId: key.chainId,
    agentId: key.agentId,
    image: avatar.startsWith("https://") ? avatar : "",
    description: text(doc, "description").slice(0, 280),
    ownerKyc: "",
    ownerReputationGitcoin: "",
  };
}
