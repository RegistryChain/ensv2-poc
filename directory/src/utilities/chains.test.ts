import { describe, expect, it } from 'vitest'

import {
  chainById,
  chainBySlug,
  chainIdOf,
  chainIdVariants,
  chainName,
  ERC8004_CHAINS,
  explorerAddressUrl,
  explorerBlockUrl,
  explorerOrigin,
  identityRegistryFor,
  MAINNET_IDENTITY_REGISTRY,
  parseEip155,
  scanAgentUrl,
  TESTNET_IDENTITY_REGISTRY,
} from './chains'

describe('ERC8004_CHAINS', () => {
  it('has unique ids and slugs, Ethereum and Base first', () => {
    expect(new Set(ERC8004_CHAINS.map((c) => c.id)).size).toBe(ERC8004_CHAINS.length)
    expect(new Set(ERC8004_CHAINS.map((c) => c.slug)).size).toBe(ERC8004_CHAINS.length)
    expect(ERC8004_CHAINS.slice(0, 2).map((c) => c.slug)).toEqual(['ethereum', 'base'])
  })

  it('uses the mainnet registry on mainnets and the testnet registry on testnets', () => {
    expect(ERC8004_CHAINS.filter((c) => !c.testnet).every((c) => c.identityRegistry === MAINNET_IDENTITY_REGISTRY)).toBe(true)
    expect(ERC8004_CHAINS.filter((c) => c.testnet).every((c) => c.identityRegistry === TESTNET_IDENTITY_REGISTRY)).toBe(true)
    expect(chainById(8453)).toMatchObject({ slug: 'base', name: 'Base', testnet: false })
    expect(chainBySlug('BASE-sepolia')).toMatchObject({ id: 84532, testnet: true })
  })
})

describe('chain ids as stored', () => {
  it('reads a number or a numeric string, nothing else', () => {
    expect(chainIdOf(8453)).toBe(8453)
    expect(chainIdOf('8453')).toBe(8453)
    expect(chainIdOf(' 1 ')).toBe(1)
    expect(chainIdOf('base')).toBeNull()
    expect(chainIdOf(0)).toBeNull()
    expect(chainIdOf(null)).toBeNull()
  })

  it('parses eip155 registries and names both spellings', () => {
    expect(parseEip155(`eip155:8453:${MAINNET_IDENTITY_REGISTRY}`)).toEqual({ chainId: 8453, address: MAINNET_IDENTITY_REGISTRY })
    expect(parseEip155('eip155:x:0x00')).toBeNull()
    expect(chainIdVariants(8453)).toEqual([8453, '8453'])
  })
})

describe('links', () => {
  it('names known chains and falls back to the id', () => {
    expect(chainName(1)).toBe('Ethereum')
    expect(chainName(56)).toBe('BNB Smart Chain')
    expect(chainName(4663)).toBe('Robinhood Chain')
    expect(chainName(999999)).toBe('Chain 999999')
  })

  it('links to the chain’s own explorer, never another chain’s', () => {
    expect(explorerAddressUrl(8453, '0xabc')).toBe('https://basescan.org/address/0xabc')
    expect(explorerAddressUrl(59144, '0xabc')).toBe('https://lineascan.build/address/0xabc')
    expect(explorerAddressUrl(999999, '0xabc')).toBe('')
    expect(explorerAddressUrl(1, '')).toBe('')
    expect(explorerBlockUrl(1, 24339871)).toBe('https://etherscan.io/block/24339871')
    expect(explorerOrigin(11155111)).toBe('https://sepolia.etherscan.io')
  })

  it('links to 8004scan on the mainnet or testnet host', () => {
    expect(scanAgentUrl(1, '42')).toBe('https://8004scan.io/agents/mainnet/42')
    expect(scanAgentUrl(8453, '42')).toBe('https://8004scan.io/agents/base/42')
    expect(scanAgentUrl(11155111, '42')).toBe('https://testnet.8004scan.io/agents/sepolia/42')
    expect(scanAgentUrl(4663, '42')).toBe('https://8004scan.io/agents/4663/42')
    expect(scanAgentUrl(999999, '42')).toBe('')
    expect(ERC8004_CHAINS.filter((c) => !c.testnet)).toHaveLength(27)
    expect(scanAgentUrl(1, 'x')).toBe('')
    expect(identityRegistryFor(84532)).toBe(TESTNET_IDENTITY_REGISTRY)
    expect(identityRegistryFor(999999)).toBe('')
  })
})

describe('register chains', () => {
  it('names the chains of the register list, without adding them to the agent chains', () => {
    expect(chainName(250)).toBe('Fantom')
    expect(chainName(146)).toBe('Sonic')
    expect(chainName(291)).toBe('Orderly')
    expect(chainById(250)).toBeUndefined()
    expect(chainName(999999)).toBe('Chain 999999')
  })
})
