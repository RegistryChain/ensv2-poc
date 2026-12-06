import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import type { Agent } from '@/lib/agents'
import { AgentCard } from './AgentCard'
import { KycBadge } from './KycBadge'

const AGENT: Agent = {
  name: 'Acme Ops',
  universeName: 'acme-ops-167.universe.eth',
  owner: '0x1111111111111111111111111111111111111111',
  chainId: 1,
  agentId: '167',
  image: '',
  description: '',
  ownerKyc: '',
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
