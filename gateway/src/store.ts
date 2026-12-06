import { MongoClient, type Collection } from "mongodb";

export type EntityDocument = Record<string, unknown> & { _id: string };

/** Read-only view of the refactored entity store (database `EntityId`, collection `entities`). */
export interface EntityStore {
  get(id: string): Promise<EntityDocument | null>;
  /** The first of `ids` (in that order) that exists, in one round trip. */
  getFirst(ids: readonly string[]): Promise<EntityDocument | null>;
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
}
