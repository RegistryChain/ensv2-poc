import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import type { Agent } from '@/lib/agents'
import { FeatureCardsView, type FeatureState } from './FeatureCards'

const OWNER = '0x1111111111111111111111111111111111111111'

const AGENT: Agent = {
  name: 'Acme Ops',
  universeName: 'acme-ops-167.universe.eth',
  owner: OWNER,
  chainId: 1,
  agentId: '167',
  image: '',
  description: '',
  ownerKyc: '',
  ownerReputationGitcoin: '',
}

const render = (state: Partial<FeatureState>) =>
  renderToStaticMarkup(<FeatureCardsView address={null} ownAgent={null} registrar {...state} />)

/** The CTA links in card order, as [href, label]. */
const ctas = (html: string) => [...html.matchAll(/<a class="btn[^"]*" href="([^"]+)">([^<]+)<\/a>/g)].map((m) => [m[1], m[2]])

describe('feature cards', () => {
  it('shows the four capabilities in order', () => {
    const html = render({})
    const titles = [...html.matchAll(/<h3>(.*?)<\/h3>/g)].map((m) => m[1]!.replace(/<[^>]+>/g, ''))
    expect(titles).toEqual(['Claim your universe.eth', 'Create an ERC-8004 agent', 'KYC your agent', 'Show your Human Passport reputation'])
  })

  it('disconnected: Claim goes to /mine, Create to /new, KYC and reputation ask to connect and go to /mine', () => {
    expect(ctas(render({}))).toEqual([
      ['/mine', 'Claim a name'],
      ['/new', 'Create an agent'],
      ['/mine', 'Connect wallet'],
      ['/mine', 'Connect wallet'],
    ])
  })

  it("connected with an agent: KYC and reputation deep-link to the owner's own agent", () => {
    expect(ctas(render({ address: OWNER, ownAgent: AGENT }))).toEqual([
      ['/mine', 'Claim a name'],
      ['/new', 'Create an agent'],
      ['/agent/acme-ops-167.universe.eth', 'Verify the owner'],
      ['/agent/acme-ops-167.universe.eth', 'Show my score'],
    ])
  })

  it('connected with an already verified, scored agent: points at the badge and the score', () => {
    const agent: Agent = { ...AGENT, ownerKyc: 'zkpassport', ownerReputationGitcoin: '25.5' }
    expect(ctas(render({ address: OWNER, ownAgent: agent })).slice(2)).toEqual([
      ['/agent/acme-ops-167.universe.eth', 'See your badge'],
      ['/agent/acme-ops-167.universe.eth', 'See your score'],
    ])
  })

  it('connected without an agent (or before it loads): KYC and reputation go to /mine, no connect prompt', () => {
    const html = render({ address: OWNER })
    expect(html).not.toContain('Connect wallet')
    expect(ctas(html).slice(2)).toEqual([
      ['/mine', 'Verify the owner'],
      ['/mine', 'Show my score'],
    ])
  })

  it('without the registrar, Claim says coming soon and has no CTA', () => {
    const html = render({ registrar: false })
    expect(html).toContain('Coming soon')
    expect(html).not.toContain('Claim a name')
    expect(ctas(html)).toHaveLength(3)
  })

  it('names no dollar price for the rent', () => {
    const html = render({})
    expect(html).toContain('rented yearly at the ENS standard price')
    expect(html).not.toMatch(/\$\s*\d/)
  })
})
