# site

Agents on `universe.eth`: ERC-8004 agents on Ethereum mainnet, each with its name `<agent>.universe.eth`, and a wallet login that shows the agents that wallet owns.

**Data: the universe.eth gateway.** This site has no database. It was written new for the hackathon and reads agents from the gateway in `../gateway`, the same service that resolves `<agent>.universe.eth`: `GET /agents?q=&owner=&page=` and `GET /agents/<name>`. Both list only what the gateway resolves, so mainnet agents only for now (`ENTITY_CHAIN_IDS=1`). Set `AGENTS_API_URL` to point it at another gateway; the default is the deployed one.

| Page | What |
|---|---|
| `/` | The landing page: four feature cards (Claim your universe.eth, Create an ERC-8004 agent, KYC your agent, Show your Human Passport reputation), then six featured agents and a link to `/agents`. Claim and Create go to `/new`; KYC and reputation go to `/mine` ("Connect wallet") until a wallet is in, then to that wallet's own agent page. Claim says "Coming soon" until `NEXT_PUBLIC_UNIVERSE_REGISTRAR` is set. `src/components/FeatureCards.tsx`. |
| `/agents` | Mainnet agents as profile cards (image, name, `<agent>.universe.eth`, description, chain, owner badges). Without a search it lists agents with a profile picture (`/agents?rich=1`); search by name or ENS name finds any agent. |
| `/agent/<agent>.universe.eth` | One agent: its universe name, owner, chain and ERC-8004 agent ID. Says "You own this agent" to the owner. "Owner verified · zkPassport" when the owner wallet passed zkPassport (also on the cards); until then the logged-in owner gets the "Verify with ZKPassport" button, with the settings the gateway gives at `GET /kyc/zkpassport`. "Human Passport · <score>" when the gateway serves a fresh score for the owner wallet (also on the cards); until then the logged-in owner gets "Show my Human Passport score" when the gateway has the fetch on (`GET /reputation/gitcoin`). |
| `/mine` | Log in with a wallet; lists the agents it owns. |
| `/new` | Create an ERC-8004 agent on Ethereum mainnet from the logged-in wallet, in the Entity.ID `/form-ai` steps (Basics, Services, Capabilities, Profile, Review). One `register(agentURI)` on the Identity Registry `0x8004A169…a432`, the registration file on chain as a `data:` URI, the network fee paid by the creator. The agent index picks new Ethereum agents up every 10 minutes and the gateway then serves `<name>-<agentId>.universe.eth`; the page waits for it before calling the name live. Then **Rent a clean name**: the owner picks `<label>.universe.eth`, a term of 1, 2 or 5 years at the registrar's `price()`, approves USDC and claims through `UniverseRegistrar` (docs/registrar.md). The rent step shows only when `NEXT_PUBLIC_UNIVERSE_REGISTRAR` holds the deployed registrar. Logic and tests in `src/lib/register.ts` and `src/lib/rent.ts`. |
| `/api/owned?owner=0x…` | The same list as JSON. |
| `/api/attest` | POST, passes `{ label, agentId, claimer }` to the gateway's `/claim/attest`. |
| `/api/kyc` | POST, passes the owner's zkPassport proof `{ wallet, proofs, queryResult }` to the gateway's `/kyc/zkpassport`. |
| `/api/reputation` | POST, passes `{ wallet }` to the gateway's `/reputation/gitcoin` (fetch the owner's Human Passport score). |

Every agent is named `<slug>.universe.eth`, see `src/lib/names.ts`.

**Wallets** (`src/connectors.ts`): every browser wallet the page finds (EIP-6963, so each installed extension shows by name), Coinbase Smart Wallet (passkey, works on phones and in any browser without an extension, or the Coinbase Wallet app) and WalletConnect for mobile wallets over a QR code. WalletConnect shows only when `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` is set (a free project ID from cloud.reown.com; it is public, add the site's domain to its allowlist). The SDKs load only when picked.

```sh
pnpm dev                                    # http://localhost:3000
pnpm test && pnpm typecheck && pnpm build
```

Next: Claim (the owner mints `<agent>.universe.eth` as an ENSv2 name through a registrar under `universe.eth`).
