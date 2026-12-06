import { encodeAbiParameters, encodeEventTopics, type Log } from 'viem'
import { describe, expect, it } from 'vitest'

import {
  agentUri,
  expectedUniverseName,
  formError,
  IDENTITY_REGISTRY,
  identityRegistryAbi,
  mintedAgentId,
  registrationFile,
  emptyForm,
  type AgentForm,
} from './register'

const form: AgentForm = {
  ...emptyForm,
  name: 'Luna Trader',
  description: 'Trades for me',
  image: '',
  mcp: 'https://luna.example/mcp',
  a2a: '',
  website: '',
}

describe('formError', () => {
  it('accepts a named agent with https endpoints', () => {
    expect(formError(form)).toBeNull()
  })

  it('refuses a name with nothing usable and non-https endpoints', () => {
    expect(formError({ ...form, name: ' ..! ' })).toMatch(/name/)
    expect(formError({ ...form, a2a: 'http://luna.example' })).toMatch(/A2A/)
    expect(formError({ ...form, image: 'javascript:alert(1)' })).toMatch(/Image/)
  })
})

describe('registration file', () => {
  it('keeps the filled services only and round-trips through the data URI', () => {
    const file = registrationFile({ ...form, name: 'Lüna' })
    expect(file.services).toEqual([{ name: 'MCP', endpoint: 'https://luna.example/mcp' }])
    const uri = agentUri(file)
    expect(uri.startsWith('data:application/json;base64,')).toBe(true)
    const json = new TextDecoder().decode(Uint8Array.from(atob(uri.split(',')[1]!), (c) => c.charCodeAt(0)))
    expect(JSON.parse(json)).toEqual(file)
  })
})

describe('registration file from every step', () => {
  it('writes profile links first, then endpoints with their tools and skills, trusts and x402', () => {
    const file = registrationFile({
      ...form,
      mcpTools: 'quote, trade ,',
      a2a: 'https://luna.example/a2a',
      a2aSkills: 'research',
      website: 'https://luna.example',
      x: '@luna',
      github: 'luna-labs',
      trusts: ['tee-attestation', 'reputation'],
      x402: true,
    })
    expect(file.services).toEqual([
      { name: 'web', endpoint: 'https://luna.example' },
      { name: 'twitter', endpoint: 'https://x.com/luna' },
      { name: 'github', endpoint: 'https://github.com/luna-labs' },
      { name: 'MCP', endpoint: 'https://luna.example/mcp', mcpTools: ['quote', 'trade'] },
      { name: 'A2A', endpoint: 'https://luna.example/a2a', a2aSkills: ['research'] },
    ])
    expect(file.supportedTrusts).toEqual(['reputation', 'tee-attestation'])
    expect(file.x402support).toBe(true)
  })

  it('refuses a malformed email, X handle or GitHub name', () => {
    expect(formError({ ...form, email: 'luna' })).toMatch(/Email/)
    expect(formError({ ...form, x: 'https://x.com/luna' })).toMatch(/X handle/)
    expect(formError({ ...form, github: 'a/b' })).toMatch(/GitHub/)
  })
})

describe('expectedUniverseName', () => {
  it('follows the agent index: <name>-<agentId>, agent-<agentId> without a name', () => {
    expect(expectedUniverseName('Luna Trader', 42n)).toBe('luna-trader-42.universe.eth')
    expect(expectedUniverseName('!!!', '7')).toBe('agent-7.universe.eth')
    const long = expectedUniverseName('a'.repeat(80), 123456n)
    expect(long.split('.')[0]!.length).toBe(63)
  })
})

describe('mintedAgentId', () => {
  const owner = '0x1111111111111111111111111111111111111111'
  const log = (who: string, id: bigint) =>
    ({
      address: IDENTITY_REGISTRY,
      topics: encodeEventTopics({ abi: identityRegistryAbi, eventName: 'Registered', args: { agentId: id, owner: who as `0x${string}` } }),
      data: encodeAbiParameters([{ type: 'string' }], ['data:']),
    }) as unknown as Log

  it("reads the creator's agentId, skipping other mints in the receipt", () => {
    expect(mintedAgentId([log('0x2222222222222222222222222222222222222222', 1n), log(owner, 9n)], owner)).toBe(9n)
  })

  it('throws when the receipt has no mint for the creator', () => {
    expect(() => mintedAgentId([], owner)).toThrow(/no new agent/)
  })
})

describe('ENS link', () => {
  it('adds the ENS service and its registry entry once the name is known', () => {
    const file = registrationFile(form, { name: 'luna-trader-42.universe.eth', agentId: '42' })
    expect(file.services).toContainEqual({ name: 'ENS', endpoint: 'luna-trader-42.universe.eth' })
    expect(file.registrations).toEqual([{ agentId: 42, agentRegistry: `eip155:1:${IDENTITY_REGISTRY}` }])
    expect(registrationFile(form).services.some((s) => s.name === 'ENS')).toBe(false)
    expect(registrationFile(form).registrations).toEqual([])
  })
})
