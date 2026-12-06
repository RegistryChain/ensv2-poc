import type { VerificationOptions } from '@zkpassport/ui/react-button'

import type { KycSettings } from './agents'

/**
 * The zkPassport request the owner's button sends. The query is empty on purpose: the button requires one (or a
 * policy id), and an empty query with `bind` becomes `{ bind: { user_address } }`, the same query the gateway
 * rebuilds in `POST /kyc/zkpassport`. Nothing about the person is disclosed or compared.
 */
export function zkPassportRequest(account: `0x${string}`, settings: KycSettings) {
  return {
    purpose: 'Show that the owner of this agent is a verified person. Nothing about you is shared.',
    query: {},
    bind: { account },
    service: { domain: settings.domain, scope: settings.scope, devMode: settings.devMode, uniqueIdentifierType: 'non-salted' },
  } satisfies VerificationOptions
}
