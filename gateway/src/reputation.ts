import { MongoClient, type Collection } from "mongodb";

/**
 * zkPassport status of a wallet. Never personal data: no name, birthdate, nationality, document number, MRZ or
 * image. `idHash` is sha256 of zkPassport's scope-bound unique identifier, so the same passport can be recognised
 * later without keeping the identifier itself.
 */
export interface ZkPassportStatus {
  verified: boolean;
  /** `YYYY-MM-DD` */
  verifiedAt: string;
  /** `0x` + sha256 hex of the unique identifier */
  idHash: string;
}

/** The wallet's Human Passport (formerly Gitcoin Passport) score, as the Human Passport API gave it. Nothing else. */
export interface GitcoinScore {
  score: number;
  /** `YYYY-MM-DD` */
  fetchedAt: string;
}

/** One row of `agent-reputation`, keyed by lowercase wallet. */
export interface ReputationDocument {
  _id: string;
  zkpassport?: ZkPassportStatus;
  gitcoin?: GitcoinScore;
}

/** Owner reputation, by wallet (MongoDB `agent-reputation`, next to the agent index). The agent index is never written. */
export interface ReputationStore {
  /** The wallets of `wallets` (lowercased) that passed zkPassport. */
  zkPassportVerified(wallets: readonly string[]): Promise<Set<string>>;
  setZkPassport(wallet: string, status: ZkPassportStatus): Promise<void>;
  /** The stored Gitcoin scores of `wallets`, by lowercase wallet (fresh or not). */
  gitcoinScores(wallets: readonly string[]): Promise<Map<string, GitcoinScore>>;
  setGitcoin(wallet: string, score: GitcoinScore): Promise<void>;
}

const unique = (wallets: readonly string[]) => [...new Set(wallets.filter(Boolean).map((w) => w.toLowerCase()))];

export class MongoReputationStore implements ReputationStore {
  private collection: Collection<ReputationDocument>;

  constructor(
    private client: MongoClient,
    db: string,
    collection: string,
  ) {
    this.collection = client.db(db).collection<ReputationDocument>(collection);
  }

  /** `url`'s user needs readWrite on this collection only to verify; read is enough to serve the label. */
  static connect(url: string, db: string, collection: string): MongoReputationStore {
    return new MongoReputationStore(new MongoClient(url, { appName: "ensv2-poc-gateway-reputation" }), db, collection);
  }

  async zkPassportVerified(wallets: readonly string[]): Promise<Set<string>> {
    const ids = unique(wallets);
    if (!ids.length) return new Set();
    const rows = await this.collection
      .find({ _id: { $in: ids }, "zkpassport.verified": true }, { projection: { _id: 1 }, maxTimeMS: 5000 })
      .toArray();
    return new Set(rows.map((r) => r._id));
  }

  async setZkPassport(wallet: string, status: ZkPassportStatus): Promise<void> {
    const { verified, verifiedAt, idHash } = status;
    // `$set` on the sub-document only: other sources of the row (a later Gitcoin score) stay.
    await this.collection.updateOne({ _id: wallet.toLowerCase() }, { $set: { zkpassport: { verified, verifiedAt, idHash } } }, { upsert: true });
  }

  async gitcoinScores(wallets: readonly string[]): Promise<Map<string, GitcoinScore>> {
    const ids = unique(wallets);
    if (!ids.length) return new Map();
    const rows = await this.collection
      .find({ _id: { $in: ids }, gitcoin: { $exists: true } }, { projection: { _id: 1, gitcoin: 1 }, maxTimeMS: 5000 })
      .toArray();
    return new Map(rows.map((r) => [r._id, r.gitcoin!]));
  }

  async setGitcoin(wallet: string, value: GitcoinScore): Promise<void> {
    const { score, fetchedAt } = value;
    // `$set` on the sub-document only: the zkPassport status of the row stays.
    await this.collection.updateOne({ _id: wallet.toLowerCase() }, { $set: { gitcoin: { score, fetchedAt } } }, { upsert: true });
  }

  close(): Promise<void> {
    return this.client.close();
  }
}

/** In-memory store for tests and local runs. */
export class MemoryReputationStore implements ReputationStore {
  readonly rows = new Map<string, ReputationDocument>();

  constructor(rows: ReputationDocument[] = []) {
    for (const r of rows) this.rows.set(r._id.toLowerCase(), r);
  }

  async zkPassportVerified(wallets: readonly string[]): Promise<Set<string>> {
    return new Set(unique(wallets).filter((w) => this.rows.get(w)?.zkpassport?.verified === true));
  }

  async setZkPassport(wallet: string, status: ZkPassportStatus): Promise<void> {
    const _id = wallet.toLowerCase();
    const { verified, verifiedAt, idHash } = status;
    this.rows.set(_id, { ...this.rows.get(_id), _id, zkpassport: { verified, verifiedAt, idHash } });
  }

  async gitcoinScores(wallets: readonly string[]): Promise<Map<string, GitcoinScore>> {
    const out = new Map<string, GitcoinScore>();
    for (const w of unique(wallets)) {
      const gitcoin = this.rows.get(w)?.gitcoin;
      if (gitcoin) out.set(w, gitcoin);
    }
    return out;
  }

  async setGitcoin(wallet: string, value: GitcoinScore): Promise<void> {
    const _id = wallet.toLowerCase();
    const { score, fetchedAt } = value;
    this.rows.set(_id, { ...this.rows.get(_id), _id, gitcoin: { score, fetchedAt } });
  }
}

/**
 * The owners of `owners` that passed zkPassport. A reputation store that is down or refuses the read leaves the
 * label empty and is logged; it never fails name resolution or the agent list.
 */
export async function verifiedOwners(
  reputation: ReputationStore | undefined,
  owners: readonly string[],
  log: (line: Record<string, unknown>) => void = (line) => console.log(JSON.stringify(line)),
): Promise<Set<string>> {
  if (!reputation) return new Set();
  try {
    return await reputation.zkPassportVerified(owners);
  } catch (e) {
    log({ msg: "error", source: "reputation", error: (e as Error).message });
    return new Set();
  }
}

/** Days since `fetchedAt` (`YYYY-MM-DD`) at `now` (seconds); Infinity for a malformed day. */
export function ageInDays(fetchedAt: string, now: number): number {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(fetchedAt) ? Date.parse(`${fetchedAt}T00:00:00Z`) : Number.NaN;
  if (Number.isNaN(day)) return Number.POSITIVE_INFINITY;
  return Math.floor((now * 1000 - day) / 86_400_000);
}

/** A score as the `owner-reputation-gitcoin` text record serves it: a plain decimal, at most 2 decimals. */
export function formatScore(score: number): string {
  return Number.isFinite(score) && score >= 0 ? String(Math.round(score * 100) / 100) : "";
}

/**
 * The served Gitcoin score of each owner in `owners` that has one no older than `maxAgeDays`; absent, stale or
 * unreadable scores are left out, so the record answers `""`. A failing store is logged, never an error.
 */
export async function freshGitcoinScores(
  reputation: ReputationStore | undefined,
  owners: readonly string[],
  opts: { now: number; maxAgeDays: number },
  log: (line: Record<string, unknown>) => void = (line) => console.log(JSON.stringify(line)),
): Promise<Map<string, string>> {
  if (!reputation) return new Map();
  let scores: Map<string, GitcoinScore>;
  try {
    scores = await reputation.gitcoinScores(owners);
  } catch (e) {
    log({ msg: "error", source: "reputation", error: (e as Error).message });
    return new Map();
  }
  const out = new Map<string, string>();
  for (const [wallet, { score, fetchedAt }] of scores) {
    const served = formatScore(score);
    if (served && ageInDays(fetchedAt, opts.now) <= opts.maxAgeDays) out.set(wallet, served);
  }
  return out;
}
