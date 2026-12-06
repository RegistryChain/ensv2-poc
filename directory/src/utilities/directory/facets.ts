import { registrarEqualityVariants } from '@utilities/buildEntitiesListQuery'
import { chainIdOf } from '@utilities/chains'
import { elfNameIn, loadGleifNames } from '@utilities/gleifNames'
import mongoose from 'mongoose'

import { getSharedMongoConnection } from '../mongo/client'
import {
  type DirectoryFacets,
  FACETS_COLLECTION,
  FACETS_DOC_ID,
  facetsFromDoc,
  facetsFromGroups,
  type FormNameGroup,
  interleave,
  type RegistrarFormGroup,
  featuredPages,
  rotate,
} from './facetDoc'
import { DAO_REGISTRARS, kindOfRegistrar } from './labels'
import { RANKED_SORT_FIELD } from './query'
import { rowImage } from './rows'

const ENTITY_COLLECTION = process.env.RESOLVER_COLLECTION || 'entityresolverrecords'

/** A full-collection group takes ~50 s on mainnet (3.6M records); allow ten times that. */
const GROUP_MAX_MS = 600_000

type FacetsDb = { collection: (name: string) => mongoose.mongo.Collection }

/**
 * Two full-collection passes, read from a secondary when there is one: registrar × ELF × hidden × chain
 * (types, jurisdictions, legal forms, agent chains), then ELF × form name (readable names). Read-only.
 */
export async function computeDirectoryFacets(db: FacetsDb, now = new Date()): Promise<DirectoryFacets> {
  const col = db.collection(ENTITY_COLLECTION)
  const options = { allowDiskUse: true, maxTimeMS: GROUP_MAX_MS, comment: 'directory-facets' }
  const groups = (await col
    .aggregate(
      [{ $group: { _id: { r: '$registrar', f: '$legalentity__lei__elf', h: '$v3k__hidden', c: '$erc8004__chainId' }, n: { $sum: 1 } } }],
      options,
    )
    .toArray()) as RegistrarFormGroup[]
  const names = (await col
    .aggregate(
      [
        { $match: { legalentity__lei__elf: { $type: 'string' } } },
        {
          $group: {
            _id: { f: '$legalentity__lei__elf', t: { $ifNull: ['$legalentity__type__other', '$legalentity__type'] } },
            n: { $sum: 1 },
          },
        },
      ],
      options,
    )
    .toArray()) as FormNameGroup[]
  const facets = facetsFromGroups(groups, names, now, elfNameIn(await loadGleifNames()))
  return { ...facets, featured: await pickFeatured(col, facets, now) }
}

/** Super Entities fit to lead the directory (most others on mainnet are test records); edit freely. */
const FEATURED_SUPER = [
  'supercontinent',
  'studentproof',
  'devcon-8',
  'piedpiper',
  'compass-residency',
  'good-vibe',
  '99envios',
  'speak5',
  'northstar-growth',
  'aha-syndicate',
  'ns-founders-house-media-venture',
  'lighthouse-sf',
  'field-notes-by-ace',
  'ns-cafe-corporation',
  'chain11-company',
  'acme-volter-lab',
  'matila',
].map((name) => `${name}.public.entity.id`)

/** Record ids (hex). Entity IDs repeat (GLEIF names that slug to '' or "SERIES A"); `_id` never does. */
const recordIds = (docs: Record<string, unknown>[]) => docs.map((d) => String(d._id))

/** One record per entity ID (a few Super Entities exist under two registries). */
const firstPerEntityId = (docs: Record<string, unknown>[]) =>
  docs.filter((d, i) => docs.findIndex((e) => e.entityid === d.entityid) === i)

const FEATURED_PAGES = 4
const PAGE_SIZE = 25

/**
 * The unfiltered first pages' mix, new each day. Per page of 25: up to 5 Super Entities and ranked
 * agents with a picture (5 Base, 3 Ethereum, 3 BNB, 3 other chains), 3 active DAOs with a logo,
 * the rest companies with a current LEI from different countries. Every query is small and indexed; a slice that fails is
 * left out rather than failing the facets.
 */
async function pickFeatured(col: mongoose.mongo.Collection, facets: DirectoryFacets, now: Date): Promise<string[]> {
  const day = Math.floor(now.getTime() / 86_400_000)
  const slice = <T,>(label: string, run: () => Promise<T[]>) =>
    run().catch((err: unknown): T[] => {
      // eslint-disable-next-line no-console
      console.error(`[directory-facets] featured ${label} failed:`, err instanceof Error ? err.name : 'error')
      return []
    })
  const countries = rotate(
    facets.registrar.filter((r) => r.v && kindOfRegistrar(r.v) === 'legal').slice(0, 30).map((r) => r.v),
    FEATURED_PAGES * 6,
    day,
  )
  const [supers, ranked, daos, ...legal] = await Promise.all([
    slice('super', async () =>
      rotate(
        recordIds(firstPerEntityId(await col.find({ entityid: { $in: FEATURED_SUPER } }, { projection: { entityid: 1 } }).toArray())),
        FEATURED_PAGES * 5,
        day,
      ),
    ),
    // Ranked agents (rated by 5+ distinct wallets) are few; 8004-sync's partial index holds just them.
    slice('agents', async () =>
      (
        await col
          .find(
            { 'erc8004__reputation.trust.ranked': true, v3k__hidden: { $ne: true } },
            { projection: { entityid: 1, erc8004__chainId: 1, avatar: 1, image: 1, erc8004__snapshot: 1 } },
          )
          .hint({ [RANKED_SORT_FIELD]: -1 })
          .sort({ [RANKED_SORT_FIELD]: -1 })
          .toArray()
      ).filter((d) => rowImage(d)),
    ),
    // Active DAOs with a logo: a few hundred records, found through the registrar index.
    slice('daos', async () =>
      rotate(
        recordIds(
          await col
            .find({ registrar: { $in: DAO_REGISTRARS }, entityStatus: 'Active', avatar: { $type: 'string' } }, { projection: { _id: 1 } })
            .hint({ registrar: -1 })
            .limit(200)
            .toArray(),
        ),
        FEATURED_PAGES * 3,
        day,
      ),
    ),
    ...countries.map((v) =>
      slice(v, async () =>
        rotate(
          recordIds(
            await col
              // A name that slugs to nothing gives an ID with no label (".ky.entity.id"): skip those.
              .find(
                { registrar: { $in: registrarEqualityVariants(v) }, legalentity__lei__status: 'ISSUED', entityid: /^[^.]/ },
                { projection: { _id: 1 } },
              )
              .hint({ registrar: -1 })
              .limit(50)
              .toArray(),
          ),
          2,
          day,
        ),
      ),
    ),
  ])
  const onChain = (keep: (chain: number) => boolean, n: number) =>
    rotate(recordIds(ranked.filter((d) => keep(chainIdOf(d.erc8004__chainId) ?? 1))), FEATURED_PAGES * n, day)
  return featuredPages(
    supers,
    [
      onChain((c) => c === 8453, 5),
      onChain((c) => c === 1, 3),
      onChain((c) => c === 56, 3),
      onChain((c) => ![1, 56, 8453].includes(c), 3),
      daos,
    ],
    // One company per country before any country's second.
    interleave(legal),
    FEATURED_PAGES,
    PAGE_SIZE,
  )
}

/** The one write the directory makes: replace the network's facet doc. */
export async function writeDirectoryFacets(db: FacetsDb, facets: DirectoryFacets): Promise<void> {
  const { computedAt, ...rest } = facets
  await db
    .collection(FACETS_COLLECTION)
    .replaceOne({ _id: FACETS_DOC_ID } as never, { ...rest, computedAt: new Date(computedAt) }, { upsert: true })
}

/** Compute and store one network's facets on its own short-lived client (long socket timeout, secondary reads). */
export async function refreshDirectoryFacets(uri: string): Promise<DirectoryFacets> {
  const client = new mongoose.mongo.MongoClient(uri, {
    appName: 'directory-facets',
    maxPoolSize: 2,
    readPreference: 'secondaryPreferred',
    serverSelectionTimeoutMS: 15_000,
    socketTimeoutMS: GROUP_MAX_MS + 60_000,
  })
  try {
    await client.connect()
    const db = client.db()
    const facets = await computeDirectoryFacets(db)
    await writeDirectoryFacets(db, facets)
    return facets
  } finally {
    await client.close()
  }
}

const CACHE_MS = 10 * 60_000
const cache = new Map<string, { at: number; facets: DirectoryFacets | null }>()

/**
 * The network's facet doc, cached per warm instance for ten minutes. Missing, malformed or
 * unreachable reads as null: the page then hides counts instead of showing zeros.
 * shortcut: per-instance memory cache, move to the Next data cache if instances multiply.
 */
export async function readDirectoryFacets(uri: string): Promise<DirectoryFacets | null> {
  const hit = cache.get(uri)
  if (hit && Date.now() - hit.at < CACHE_MS) {
    return hit.facets
  }
  let facets: DirectoryFacets | null = null
  try {
    const conn = await getSharedMongoConnection(uri)
    facets = facetsFromDoc(
      await conn.collection(FACETS_COLLECTION).findOne({ _id: FACETS_DOC_ID } as never, { maxTimeMS: 2000 }),
    )
  } catch {
    return null // not cached: the next request retries
  }
  cache.set(uri, { at: Date.now(), facets })
  return facets
}
