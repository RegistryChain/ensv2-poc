import { MongoClient, type Collection, type Filter } from "mongodb";
import { agentKeyPrefixes, onChains } from "./agents.js";

export type EntityDocument = Record<string, unknown> & { _id: string };

/** A page of ERC-8004 agents on `chainIds`, by `_agentKey` descending; `q` matches the name or the start of the `_id`. */
export interface AgentQuery {
  chainIds: readonly number[];
  q?: string;
  /** Owner wallets, in every case the store may hold them. */
  owners?: readonly string[];
  /** Only agents with an https image (these nearly always carry a real name and description too). */
  rich?: boolean;
  page: number;
  limit: number;
}

/** Fields `/agents` reads; everything else stays in the store. */
const AGENT_FIELDS = { _agentKey: 1, name: 1, owner: 1, avatar: 1, description: 1 } as const;

const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Read-only view of the agent record store (MongoDB; database and collection from the environment). */
export interface EntityStore {
  get(id: string): Promise<EntityDocument | null>;
  /** The first of `ids` (in that order) that exists, in one round trip. */
  getFirst(ids: readonly string[]): Promise<EntityDocument | null>;
  listAgents(query: AgentQuery): Promise<EntityDocument[]>;
  /** How many agents `listAgents` could page through for the same filter (page and limit ignored). */
  countAgents(query: AgentQuery): Promise<number>;
  /** Agents with `_id` `<base>-<digits>.<suffix>` for any of `bases` (`_id` and `_agentKey` only). */
  numberedAgents(bases: readonly string[], suffix: string): Promise<EntityDocument[]>;
  /** Which of `ids` exist. */
  existingIds(ids: readonly string[]): Promise<string[]>;
}

export class MongoEntityStore implements EntityStore {
  private collection: Collection<EntityDocument>;

  constructor(
    private client: MongoClient,
    db: string,
    collection: string,
  ) {
    this.collection = client.db(db).collection<EntityDocument>(collection);
  }

  static connect(url: string, db: string, collection: string): MongoEntityStore {
    // readPreference secondaryPreferred keeps PoC reads off the primary; the user is read-only anyway.
    const client = new MongoClient(url, { readPreference: "secondaryPreferred", appName: "ensv2-poc-gateway" });
    return new MongoEntityStore(client, db, collection);
  }

  get(id: string): Promise<EntityDocument | null> {
    return this.collection.findOne({ _id: id });
  }

  async getFirst(ids: readonly string[]): Promise<EntityDocument | null> {
    const found = await this.collection.find({ _id: { $in: [...ids] } }).toArray();
    for (const id of ids) {
      const doc = found.find((d) => d._id === id);
      if (doc) return doc;
    }
    return null;
  }

  private filter(query: AgentQuery): Filter<EntityDocument> {
    // The `_agentKey` range uses the `agent_key` index (partial on $exists), the sort walks it too.
    const filter: Filter<EntityDocument> = { _agentKey: { $exists: true, $in: agentKeyPrefixes(query.chainIds) } };
    if (query.owners) filter.owner = { $in: [...query.owners] };
    if (query.rich) filter.avatar = { $regex: "^https://" };
    if (query.q) {
      const q = escapeRegex(query.q);
      filter.$or = [{ name: { $regex: q, $options: "i" } }, { _id: { $regex: `^${q}` } }];
    }
    return filter;
  }

  countAgents(query: AgentQuery): Promise<number> {
    return this.collection.countDocuments(this.filter(query), { maxTimeMS: 8000 });
  }

  listAgents(query: AgentQuery): Promise<EntityDocument[]> {
    return this.collection
      .find(this.filter(query), { projection: AGENT_FIELDS, maxTimeMS: 8000 })
      .sort({ _agentKey: -1 })
      .skip(query.page * query.limit)
      .limit(query.limit)
      .toArray();
  }

  numberedAgents(bases: readonly string[], suffix: string): Promise<EntityDocument[]> {
    // One anchored regex per base, so each is an `_id` index range.
    const or = bases.map((b) => ({ _id: { $regex: `^${escapeRegex(b)}-[0-9]+\\.${escapeRegex(suffix)}$` } }));
    return this.collection.find({ $or: or } as Filter<EntityDocument>, { projection: { _id: 1, _agentKey: 1 }, maxTimeMS: 5000 }).limit(5000).toArray();
  }

  async existingIds(ids: readonly string[]): Promise<string[]> {
    const docs = await this.collection.find({ _id: { $in: [...ids] } }, { projection: { _id: 1 }, maxTimeMS: 5000 }).toArray();
    return docs.map((d) => d._id);
  }

  close(): Promise<void> {
    return this.client.close();
  }
}

/** In-memory store for tests and local runs. */
export class MemoryEntityStore implements EntityStore {
  private docs = new Map<string, EntityDocument>();

  constructor(docs: EntityDocument[] = []) {
    for (const d of docs) this.docs.set(d._id, d);
  }

  async get(id: string): Promise<EntityDocument | null> {
    return this.docs.get(id) ?? null;
  }

  async getFirst(ids: readonly string[]): Promise<EntityDocument | null> {
    for (const id of ids) if (this.docs.has(id)) return this.docs.get(id)!;
    return null;
  }

  async numberedAgents(bases: readonly string[], suffix: string): Promise<EntityDocument[]> {
    const res = bases.map((b) => new RegExp(`^${escapeRegex(b)}-[0-9]+\\.${escapeRegex(suffix)}$`));
    return [...this.docs.values()].filter((d) => res.some((r) => r.test(d._id)));
  }

  async existingIds(ids: readonly string[]): Promise<string[]> {
    return ids.filter((id) => this.docs.has(id));
  }

  async countAgents(query: AgentQuery): Promise<number> {
    return (await this.listAgents({ ...query, page: 0, limit: Number.MAX_SAFE_INTEGER })).length;
  }

  async listAgents(query: AgentQuery): Promise<EntityDocument[]> {
    const q = query.q?.toLowerCase();
    return [...this.docs.values()]
      .filter((d) => d._agentKey && onChains(d, query.chainIds))
      .filter((d) => !query.owners || query.owners.includes(String(d.owner)))
      .filter((d) => !query.rich || String(d.avatar ?? "").startsWith("https://"))
      .filter((d) => !q || String(d.name ?? "").toLowerCase().includes(q) || d._id.startsWith(q))
      .sort((a, b) => (String(a._agentKey) < String(b._agentKey) ? 1 : -1))
      .slice(query.page * query.limit, (query.page + 1) * query.limit);
  }
}
