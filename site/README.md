# site

Agents on `universe.eth` (EID-805): ERC-8004 agents on Ethereum mainnet, each with its name `<agent>.universe.eth`, and a wallet login that shows the agents that wallet owns.

**Data: the universe.eth gateway.** This site has no database and no copied Entity.ID code. It was written new for the hackathon and reads agents from the gateway in `../gateway`, the same service that resolves `<agent>.universe.eth`: `GET /agents?q=&owner=&page=` and `GET /agents/<name>`. Both list only what the gateway resolves, so mainnet agents only for now (`ENTITY_CHAIN_IDS=1`). Set `AGENTS_API_URL` to point it at another gateway; the default is the deployed one.

| Page | What |
|---|---|
| `/` | Mainnet agents, by agent ID, with search by name or Entity ID. |
| `/agent/<agent>.universe.eth` | One agent: its universe name, Entity.ID name, owner, chain and ERC-8004 agent ID. Says "You own this agent" to the owner. |
| `/mine` | Log in with a wallet; lists the agents it owns. |
| `/api/owned?owner=0x…` | The same list as JSON. |

The name is the slug of the agent's Entity.ID name under `universe.eth` (`acme.ai.entity.id` → `acme.universe.eth`), see `src/lib/names.ts`.

**Wallets** (`src/connectors.ts`): every browser wallet the page finds (EIP-6963, so each installed extension shows by name), Coinbase Smart Wallet (passkey, works on phones and in any browser without an extension, or the Coinbase Wallet app) and WalletConnect for mobile wallets over a QR code. WalletConnect shows only when `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` is set (a free project ID from cloud.reown.com; it is public, add the site's domain to its allowlist). The SDKs load only when picked.

```sh
pnpm dev                                    # http://localhost:3000
pnpm test && pnpm typecheck && pnpm build
```

Next: Claim (the owner mints `<agent>.universe.eth` as an ENSv2 name through a registrar under `universe.eth`), register a new agent, and the owner's KYC receipt.
