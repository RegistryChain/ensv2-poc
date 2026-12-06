'use server'

import {
  type DirectoryMeta,
  type DirectoryResults,
  getDirectoryMeta,
  getDirectoryResults,
  getOwnedAgents,
} from '@root/utilities/directory/getDirectoryResults'
import { parseDirectoryQuery } from '@root/utilities/directory/query'

/** The directory page: one page of rows for the URL's query; the network is re-checked here. */
export async function loadDirectoryResults(
  raw: Record<string, string | undefined>,
): Promise<DirectoryResults> {
  return getDirectoryResults(parseDirectoryQuery(raw))
}

/** Configured networks and the chosen network's nightly facet counts. */
export async function loadDirectoryMeta(network?: string): Promise<DirectoryMeta> {
  return getDirectoryMeta(parseDirectoryQuery({ network }).network)
}

/** The agents a connected wallet owns; public data, so the address needs no signature. */
export async function loadOwnedAgents(wallet: string, network?: string): Promise<DirectoryResults> {
  return getOwnedAgents(wallet, parseDirectoryQuery({ network }).network)
}
