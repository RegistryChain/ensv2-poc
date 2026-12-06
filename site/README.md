# site

Agents on `universe.eth` (EID-805): every ERC-8004 agent listed, each with its name `<agent>.ai.universe.eth`, and a wallet login that shows the agents that wallet owns.

**Data: the Entity.ID API.** This site has no database and no copied Entity.ID code. It was written new for the hackathon and reads agents from the public Entity.ID API, `GET https://entity.id/api/entities` (agents only: `registrar=AI`; owner lookups with `$or=[{"owner":…}]`). Set `ENTITY_ID_API_URL` to point it elsewhere.

| Page | What |
|---|---|
| `/` | All agents, newest first, with search by name or Entity ID. |
| `/agent/<agent>.ai.universe.eth` | One agent: its universe name, Entity.ID name, owner, chain and ERC-8004 agent ID. Says "You own this agent" to the owner. |
| `/mine` | Log in with the browser wallet (EIP-1193); lists the agents it owns. |
| `/api/owned?owner=0x…` | The same list as JSON. |

The name is the agent's Entity.ID name with `entity.id` swapped for `universe.eth` (`acme.ai.entity.id` → `acme.ai.universe.eth`), see `src/lib/names.ts`.

```sh
pnpm dev                                    # http://localhost:3000
pnpm test && pnpm typecheck && pnpm build
```

Next: Claim (the owner mints `<agent>.ai.universe.eth` as an ENSv2 name through a registrar under `universe.eth`), register a new agent, and the owner's KYC receipt.
