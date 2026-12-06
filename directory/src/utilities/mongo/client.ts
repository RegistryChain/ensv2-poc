import mongoose from 'mongoose'

/**
 * Shared driver options for resolver / API Mongo connections (not Payload).
 *
 * Phase 1 used 3s `serverSelectionTimeoutMS` / `connectTimeoutMS`; that was
 * too tight for cold TLS handshakes to Atlas from Vercel and caused spurious
 * 503s. Per-query `maxTimeMS` (5s browse / 8s search) and each route's
 * overall fail-fast budget are unchanged, so worst-case latency stays bounded.
 */
export const SHARED_MONGO_OPTIONS: mongoose.ConnectOptions = {
  maxPoolSize: 5,
  minPoolSize: 0,
  maxIdleTimeMS: 10000,
  serverSelectionTimeoutMS: 5000,
  connectTimeoutMS: 10000,
  socketTimeoutMS: 8000,
  bufferCommands: false,
  family: 4,
  autoSelectFamily: false,
}

const GLOBAL_CACHE_KEY = Symbol.for('registrychain.mongo')

type UriCacheEntry = {
  connection: mongoose.Connection | null
  connectPromise: Promise<mongoose.Connection> | null
}

type GlobalMongoCache = {
  byUri: Map<string, UriCacheEntry>
}

export type AttachDatabasePoolFn = (client: mongoose.mongo.MongoClient) => void

let attachDatabasePoolOverride: AttachDatabasePoolFn | null = null

/** Test hook: skip dynamic `@vercel/functions` import when set. */
export function setAttachDatabasePoolForTests(fn: AttachDatabasePoolFn | null): void {
  attachDatabasePoolOverride = fn
}

/** Clears globalThis connection cache between tests. */
export function resetSharedMongoCacheForTests(): void {
  const g = globalThis as typeof globalThis & { [GLOBAL_CACHE_KEY]?: GlobalMongoCache }
  delete g[GLOBAL_CACHE_KEY]
  attachDatabasePoolOverride = null
}

function getGlobalCache(): GlobalMongoCache {
  const g = globalThis as typeof globalThis & { [GLOBAL_CACHE_KEY]?: GlobalMongoCache }
  if (!g[GLOBAL_CACHE_KEY]) {
    g[GLOBAL_CACHE_KEY] = { byUri: new Map() }
  }
  return g[GLOBAL_CACHE_KEY]
}

function getUriEntry(uri: string): UriCacheEntry {
  const cache = getGlobalCache()
  let entry = cache.byUri.get(uri)
  if (!entry) {
    entry = { connection: null, connectPromise: null }
    cache.byUri.set(uri, entry)
  }
  return entry
}

function connectionNeedsRecreate(conn: mongoose.Connection): boolean {
  const state = conn.readyState
  return (
    state === mongoose.ConnectionStates.disconnected ||
    state === mongoose.ConnectionStates.uninitialized
  )
}

const VERCEL_FUNCTIONS_MODULE = '@vercel/functions'

async function attachVercelDatabasePool(conn: mongoose.Connection): Promise<void> {
  if (attachDatabasePoolOverride) {
    attachDatabasePoolOverride(conn.getClient())
    return
  }
  try {
    const { attachDatabasePool } = await import(VERCEL_FUNCTIONS_MODULE)
    attachDatabasePool(conn.getClient())
  } catch {
    // Missing package or non-Vercel runtime — connection still works.
  }
}

/**
 * One mongoose connection (and one in-flight connect) per URI on `globalThis`,
 * safe across duplicated Next.js serverless module instances in the same isolate.
 */
export async function getSharedMongoConnection(uri: string): Promise<mongoose.Connection> {
  const entry = getUriEntry(uri)

  if (entry.connection && entry.connection.readyState === mongoose.ConnectionStates.connected) {
    return entry.connection
  }

  if (entry.connection && connectionNeedsRecreate(entry.connection)) {
    entry.connection = null
    entry.connectPromise = null
  }

  if (entry.connectPromise) {
    return entry.connectPromise
  }

  entry.connectPromise = (async () => {
    try {
      const conn = await mongoose.createConnection(uri, SHARED_MONGO_OPTIONS).asPromise()
      await attachVercelDatabasePool(conn)
      entry.connection = conn
      return conn
    } catch (err) {
      entry.connectPromise = null
      entry.connection = null
      throw err
    }
  })()

  return entry.connectPromise
}
