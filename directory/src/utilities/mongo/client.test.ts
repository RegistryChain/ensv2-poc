import { beforeEach, describe, expect, it, vi } from 'vitest'

const { createConnection, asPromise, mockMongoClient, makeMockConnection, attachDatabasePool } =
  vi.hoisted(() => {
    const mockMongoClient = { kind: 'MongoClient' }
    const makeMockConnection = (readyState = 1) => ({
      readyState,
      getClient: vi.fn(() => mockMongoClient),
    })
    return {
      createConnection: vi.fn(),
      asPromise: vi.fn(),
      mockMongoClient,
      makeMockConnection,
      attachDatabasePool: vi.fn(),
    }
  })

vi.mock('mongoose', () => ({
  default: {
    createConnection,
    ConnectionStates: {
      disconnected: 0,
      connected: 1,
      connecting: 2,
      disconnecting: 3,
      uninitialized: 99,
    },
  },
}))

vi.mock('@vercel/functions', () => ({
  attachDatabasePool,
}))

describe('getSharedMongoConnection', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    vi.resetModules()
    createConnection.mockImplementation(() => ({
      asPromise,
    }))
    const { resetSharedMongoCacheForTests, setAttachDatabasePoolForTests } = await import('./client')
    resetSharedMongoCacheForTests()
    setAttachDatabasePoolForTests(null)
  })

  async function loadClient() {
    return import('./client')
  }

  it('returns the same connection instance across sequential calls', async () => {
    const conn = makeMockConnection()
    asPromise.mockResolvedValue(conn)
    const { getSharedMongoConnection, SHARED_MONGO_OPTIONS } = await loadClient()

    const a = await getSharedMongoConnection('mongodb://127.0.0.1:27017/a')
    const b = await getSharedMongoConnection('mongodb://127.0.0.1:27017/a')

    expect(a).toBe(b)
    expect(createConnection).toHaveBeenCalledTimes(1)
    expect(createConnection).toHaveBeenCalledWith(
      'mongodb://127.0.0.1:27017/a',
      SHARED_MONGO_OPTIONS,
    )
  })

  it('calls createConnection once under concurrent callers', async () => {
    const conn = makeMockConnection()
    let resolveConnect!: (c: ReturnType<typeof makeMockConnection>) => void
    asPromise.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveConnect = resolve
        }),
    )
    const { getSharedMongoConnection } = await loadClient()

    const pending = [
      getSharedMongoConnection('mongodb://127.0.0.1:27017/concurrent'),
      getSharedMongoConnection('mongodb://127.0.0.1:27017/concurrent'),
      getSharedMongoConnection('mongodb://127.0.0.1:27017/concurrent'),
    ]

    expect(createConnection).toHaveBeenCalledTimes(1)
    resolveConnect(conn)
    const results = await Promise.all(pending)
    expect(results[0]).toBe(conn)
    expect(results[1]).toBe(conn)
    expect(results[2]).toBe(conn)
  })

  it('clears in-flight cache on connect failure and retries', async () => {
    asPromise.mockRejectedValueOnce(new Error('connect failed')).mockResolvedValueOnce(
      makeMockConnection(),
    )
    const { getSharedMongoConnection } = await loadClient()

    await expect(getSharedMongoConnection('mongodb://127.0.0.1:27017/retry')).rejects.toThrow(
      'connect failed',
    )
    const conn = await getSharedMongoConnection('mongodb://127.0.0.1:27017/retry')

    expect(conn).toBeDefined()
    expect(createConnection).toHaveBeenCalledTimes(2)
  })

  it('recreates when cached connection is disconnected', async () => {
    const first = makeMockConnection(0)
    const second = makeMockConnection(1)
    asPromise.mockResolvedValueOnce(first).mockResolvedValueOnce(second)
    const { getSharedMongoConnection } = await loadClient()

    const a = await getSharedMongoConnection('mongodb://127.0.0.1:27017/reconnect')
    expect(a).toBe(first)

    first.readyState = 0
    const b = await getSharedMongoConnection('mongodb://127.0.0.1:27017/reconnect')
    expect(b).toBe(second)
    expect(createConnection).toHaveBeenCalledTimes(2)
  })

  it('calls injectable attachDatabasePool with the driver client', async () => {
    const conn = makeMockConnection()
    asPromise.mockResolvedValue(conn)
    const attach = vi.fn()
    const { getSharedMongoConnection, setAttachDatabasePoolForTests } = await loadClient()
    setAttachDatabasePoolForTests(attach)

    await getSharedMongoConnection('mongodb://127.0.0.1:27017/attach')

    expect(attach).toHaveBeenCalledWith(mockMongoClient)
    expect(conn.getClient).toHaveBeenCalled()
  })

  it('calls @vercel/functions attachDatabasePool when injectable hook is unset', async () => {
    const conn = makeMockConnection()
    asPromise.mockResolvedValue(conn)
    const { getSharedMongoConnection } = await loadClient()

    await getSharedMongoConnection('mongodb://127.0.0.1:27017/vercel-attach')

    expect(attachDatabasePool).toHaveBeenCalledWith(mockMongoClient)
  })

  it('exports SHARED_MONGO_OPTIONS for resolver connections', async () => {
    const { SHARED_MONGO_OPTIONS } = await loadClient()
    expect(SHARED_MONGO_OPTIONS).toEqual({
      maxPoolSize: 5,
      minPoolSize: 0,
      maxIdleTimeMS: 10000,
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS: 10000,
      socketTimeoutMS: 8000,
      bufferCommands: false,
      family: 4,
      autoSelectFamily: false,
    })
  })

  it('does not fail connect when attachDatabasePool throws', async () => {
    const conn = makeMockConnection()
    asPromise.mockResolvedValue(conn)
    attachDatabasePool.mockImplementationOnce(() => {
      throw new Error('attach unavailable')
    })
    const { getSharedMongoConnection } = await loadClient()

    await expect(
      getSharedMongoConnection('mongodb://127.0.0.1:27017/attach-fail'),
    ).resolves.toBe(conn)
  })
})
