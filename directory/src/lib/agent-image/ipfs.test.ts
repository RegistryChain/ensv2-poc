import { describe, expect, it } from 'vitest'

import { ipfsGatewayUrl } from './ipfs'

describe('ipfsGatewayUrl', () => {
  it('serves ipfs:// links, with or without an ipfs/ prefix, through Filebase', () => {
    expect(ipfsGatewayUrl('ipfs://Qm1/a.png')).toBe('https://ipfs.filebase.io/ipfs/Qm1/a.png')
    expect(ipfsGatewayUrl('ipfs://ipfs/bafy1')).toBe('https://ipfs.filebase.io/ipfs/bafy1')
  })

  it('moves rate-limited public gateway links to Filebase', () => {
    expect(ipfsGatewayUrl('https://ipfs.io/ipfs/Qm1')).toBe('https://ipfs.filebase.io/ipfs/Qm1')
    expect(ipfsGatewayUrl('https://gateway.pinata.cloud/ipfs/Qm1/1.png')).toBe('https://ipfs.filebase.io/ipfs/Qm1/1.png')
  })

  it('leaves every other value alone', () => {
    expect(ipfsGatewayUrl('https://api.freaks.one/ipfs/bafy1/673.png')).toBe('https://api.freaks.one/ipfs/bafy1/673.png')
    expect(ipfsGatewayUrl('https://example.com/ipfs.io/ipfs/x')).toBe('https://example.com/ipfs.io/ipfs/x')
    expect(ipfsGatewayUrl('data:image/png;base64,AA')).toBe('data:image/png;base64,AA')
    expect(ipfsGatewayUrl('')).toBe('')
  })
})
