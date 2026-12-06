# directory

The Entity.ID Directory front end, cloned from Demo-UI (EID-805) as a standalone Next.js app for the ENSv2 POC. It lists ERC-8004 agents of every chain (and every other record type through the filters), and a connected wallet sees the agents it owns. Claiming an agent into `<name>.universe.eth` and ZK KYC come next.

| Page | What |
|---|---|
| `/` | The Directory: search, filters (jurisdiction & registry, legal form, chain, reviews, formed), sort, pages. Agents by default. |
| `/my-agents` | Agents whose `owner` is the connected wallet (injected EIP-1193 wallet, no sign-in provider). |
| `/entity/<entity-id>` | A short public record with its owner wallet. |

```sh
cp .env.example .env.local   # read-only resolver DB URIs; never commit them
pnpm dev                     # http://localhost:3000
pnpm test && pnpm typecheck && pnpm build
```

## What came from Demo-UI, and what did not

- Copied as is (keep in step with Demo-UI `src/`): `utilities/directory/*`, `utilities/buildEntitiesListQuery.ts`, `utilities/chains.ts`, `utilities/entityNames.ts`, `utilities/gleifNames.ts`, `utilities/mongo/client.ts`, `lib/agent-image/ipfs.ts`, `components/blocks/EntitiesTable/*` and their tests, the chain icons.
- Trimmed: `utilities/resolverDb.ts` keeps only the directory's read path (plus `ownerVariants` and `fetchRecordByEntityId`). `getDirectoryResults.ts` drops the KYC badges, which Demo-UI reads from Payload. `EntitiesTable/index.tsx` drops the CMS block wrapper, theme and Intercom.
- Not copied: Payload CMS, its collections and admin, Privy sign-in, billing, claims, the full record page (RecordV2), the proprietary UntitledSans font (Inter replaces it), and any `.env`.

The app only reads. Point it at a read-only database user.
