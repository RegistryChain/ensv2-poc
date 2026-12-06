/** Filebase's public gateway; ipfs.io rate-limits us. */
export const IPFS_GATEWAY = 'https://ipfs.filebase.io/ipfs/'

/** Public gateways that answer us 429, time out or are gone; their links are served through Filebase instead. */
const PUBLIC_GATEWAY = /^https:\/\/(?:ipfs\.io|dweb\.link|cloudflare-ipfs\.com|gateway\.pinata\.cloud)\/ipfs\//

/** `ipfs://<cid>[/path]`, or a public gateway's link, as a Filebase gateway URL for display; any other value unchanged. */
export function ipfsGatewayUrl(uri: string): string {
  if (uri.startsWith('ipfs://')) {
    // Some registration files write ipfs://ipfs/<cid>.
    return `${IPFS_GATEWAY}${uri.slice('ipfs://'.length).replace(/^ipfs\//, '')}`
  }
  return uri.replace(PUBLIC_GATEWAY, IPFS_GATEWAY)
}
