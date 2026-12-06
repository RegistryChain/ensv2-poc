import { getAddress, isAddress } from "viem";
import { ageInDays, formatScore, type GitcoinScore, type ReputationStore } from "./reputation.js";
import type { EntityStore } from "./store.js";

/** Human Passport (formerly Gitcoin Passport) Stamps API v2: one scorer, its API key stays on the gateway. */
export interface HumanPassportSettings {
  apiKey: string;
  scorerId: string;
  /** Default `https://api.passport.xyz`. */
  apiUrl?: string;
}

export const HUMAN_PASSPORT_API = "https://api.passport.xyz";

export class GitcoinRefused extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 502,
  ) {
    super(message);
  }
}

/**
 * The wallet's score from `GET /v2/stamps/{scorer_id}/score/{address}` (`X-API-KEY`). Only `score` is read; the
 * stamps and the rest of the answer are dropped here.
 */
export async function fetchHumanPassportScore(
  wallet: string,
  settings: HumanPassportSettings,
  fetchFn: typeof fetch = fetch,
): Promise<number> {
  const base = (settings.apiUrl ?? HUMAN_PASSPORT_API).replace(/\/+$/, "");
  const url = `${base}/v2/stamps/${encodeURIComponent(settings.scorerId)}/score/${getAddress(wallet.toLowerCase())}`;
  let res: Response;
  try {
    res = await fetchFn(url, { headers: { "X-API-KEY": settings.apiKey, Accept: "application/json" }, signal: AbortSignal.timeout(60_000) });
  } catch (e) {
    throw new GitcoinRefused(`Human Passport is not answering: ${(e as Error).message}`, 502);
  }
  if (!res.ok) throw new GitcoinRefused(`Human Passport answered ${res.status}`, 502);
  const body = (await res.json().catch(() => null)) as { score?: unknown; error?: unknown } | null;
  const score = typeof body?.score === "string" || typeof body?.score === "number" ? Number(body.score) : Number.NaN;
  if (!Number.isFinite(score) || score < 0) {
    throw new GitcoinRefused(`Human Passport gave no score${typeof body?.error === "string" ? `: ${body.error}` : ""}`, 502);
  }
  return score;
}

/**
 * `POST /reputation/gitcoin` `{ wallet }`: fetch the wallet's Human Passport score and store it in its
 * `agent-reputation` row. Only for a wallet that owns a served agent, and at most once a day per wallet (a score
 * above 0 fetched today is answered from the store), so the route cannot spend the API quota on arbitrary wallets.
 */
export async function refreshGitcoin(
  body: unknown,
  deps: { settings: HumanPassportSettings; reputation: ReputationStore; store: EntityStore; chainIds: readonly number[]; now: number; fetchFn?: typeof fetch },
): Promise<{ wallet: string; score: GitcoinScore; cached: boolean }> {
  const { wallet } = (body ?? {}) as Record<string, unknown>;
  if (typeof wallet !== "string" || !isAddress(wallet, { strict: false })) throw new GitcoinRefused("wallet is not an address", 400);
  const lower = wallet.toLowerCase();
  const owned = await deps.store.listAgents({ chainIds: deps.chainIds, owners: [...new Set([lower, getAddress(lower)])], page: 0, limit: 1 });
  if (!owned.length) throw new GitcoinRefused("this wallet owns no agent on universe.eth", 403);
  const stored = (await deps.reputation.gitcoinScores([lower])).get(lower);
  // A 0 is fetched again: the owner may have just added stamps on Human Passport.
  if (stored && stored.score > 0 && formatScore(stored.score) && ageInDays(stored.fetchedAt, deps.now) === 0) return { wallet: lower, score: stored, cached: true };
  const score: GitcoinScore = {
    score: Math.round((await fetchHumanPassportScore(lower, deps.settings, deps.fetchFn)) * 100) / 100,
    fetchedAt: new Date(deps.now * 1000).toISOString().slice(0, 10),
  };
  await deps.reputation.setGitcoin(lower, score);
  return { wallet: lower, score, cached: false };
}
