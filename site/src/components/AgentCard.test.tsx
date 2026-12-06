import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import type { Agent } from '@/lib/agents'
import { AgentCard } from './AgentCard'
import { KycBadge } from './KycBadge'
import { ScorePill } from './ScorePill'

const AGENT: Agent = {
  name: 'Acme Ops',
  universeName: 'acme-ops-167.universe.eth',
  owner: '0x1111111111111111111111111111111111111111',
  chainId: 1,
  agentId: '167',
  image: '',
  description: '',
  ownerKyc: '',
  ownerReputationGitcoin: '',
}

const BADGE = 'Owner verified · zkPassport'

describe('owner KYC badge', () => {
  it('shows on the card of an agent whose owner passed zkPassport', () => {
    expect(renderToStaticMarkup(<AgentCard agent={{ ...AGENT, ownerKyc: 'zkpassport' }} />)).toContain(BADGE)
  })

  it('does not show without the label', () => {
    expect(renderToStaticMarkup(<AgentCard agent={AGENT} />)).not.toContain(BADGE)
  })

  it('the badge the agent page uses renders for zkpassport only', () => {
    expect(renderToStaticMarkup(<KycBadge ownerKyc="zkpassport" />)).toContain(BADGE)
    expect(renderToStaticMarkup(<KycBadge ownerKyc="" />)).toBe('')
  })
})

describe('agent card profile', () => {
  it('shows the name, the universe name, chain and the description', () => {
    const html = renderToStaticMarkup(<AgentCard agent={{ ...AGENT, description: 'Runs ops for Acme' }} />)
    expect(html).toContain('Acme Ops')
    expect(html).toContain('acme-ops-167.universe.eth')
    expect(html).toContain('Ethereum · #167')
    expect(html).toContain('Runs ops for Acme')
  })

  it('shows the image when there is one, initials otherwise', () => {
    expect(renderToStaticMarkup(<AgentCard agent={{ ...AGENT, image: 'https://x.example/a.png' }} />)).toContain('src="https://x.example/a.png"')
    const html = renderToStaticMarkup(<AgentCard agent={AGENT} />)
    expect(html).not.toContain('<img')
    expect(html).toContain('>AO<')
  })
})

describe('owner Human Passport score pill', () => {
  it('shows the score on the card, next to the KYC badge', () => {
    const html = renderToStaticMarkup(<AgentCard agent={{ ...AGENT, ownerKyc: 'zkpassport', ownerReputationGitcoin: '25.5' }} />)
    expect(html).toContain('Human Passport · 25.5')
    expect(html).toContain(BADGE)
    expect(renderToStaticMarkup(<AgentCard agent={{ ...AGENT, ownerReputationGitcoin: '0' }} />)).toContain('Human Passport · 0')
  })

  it('does not show without a score', () => {
    expect(renderToStaticMarkup(<AgentCard agent={AGENT} />)).not.toContain('Human Passport')
    expect(renderToStaticMarkup(<ScorePill score="" />)).toBe('')
  })
})

describe('human marks next to the name', () => {
  it('shows a blue check and the score for a verified, scored owner', () => {
    const html = renderToStaticMarkup(<AgentCard agent={{ ...AGENT, ownerKyc: 'zkpassport', ownerReputationGitcoin: '32.5' }} />)
    expect(html).toContain('hcheck hcheck-on')
    expect(html).toContain('HP 32.5')
  })

  it('shows an outlined check and "HP –" for every other agent', () => {
    const html = renderToStaticMarkup(<AgentCard agent={AGENT} />)
    expect(html).toContain('No verified human yet')
    expect(html).toContain('HP –')
    expect(html).not.toContain('hcheck-on')
  })
})
