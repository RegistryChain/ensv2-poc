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

/** One row of `agent-reputation`, keyed by lowercase wallet. */
export interface ReputationDocument {
  _id: string;
  zkpassport?: ZkPassportStatus;
}

/** Owner reputation, by wallet (MongoDB `agent-reputation`, next to the agent index). The agent index is never written. */
export interface ReputationStore {
  /** The wallets of `wallets` (lowercased) that passed zkPassport. */
  zkPassportVerified(wallets: readonly string[]): Promise<Set<string>>;
  setZkPassport(wallet: string, status: ZkPassportStatus): Promise<void>;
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
