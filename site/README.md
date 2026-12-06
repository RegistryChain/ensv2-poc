# site

Agents on `universe.eth`: ERC-8004 agents on Ethereum mainnet, each with its name `<agent>.universe.eth`, and a wallet login that shows the agents that wallet owns.

**Data: the universe.eth gateway.** This site has no database. It was written new for the hackathon and reads agents from the gateway in `../gateway`, the same service that resolves `<agent>.universe.eth`: `GET /agents?q=&owner=&page=` and `GET /agents/<name>`. Both list only what the gateway resolves, so mainnet agents only for now (`ENTITY_CHAIN_IDS=1`). Set `AGENTS_API_URL` to point it at another gateway; the default is the deployed one.

| Page | What |
|---|---|
| `/` | The landing page: four feature cards (Claim your universe.eth, Create an ERC-8004 agent, KYC your agent, Show your Human Passport reputation), then six featured agents and a link to `/agents`. Claim goes to `/mine` (each agent there links to its Claim); Create goes to `/new`; KYC and reputation go to `/mine` ("Connect wallet") until a wallet is in, then to that wallet's own agent page. Claim says "Coming soon" until `NEXT_PUBLIC_UNIVERSE_REGISTRAR` is set. `src/components/FeatureCards.tsx`. |
| `/agents` | Mainnet agents as profile cards (image, name, `<agent>.universe.eth`, description, chain, owner badges). Without a search it lists agents with a profile picture (`/agents?rich=1`); search by name or ENS name finds any agent. |
| `/agent/<agent>.universe.eth` | One agent: its universe name, owner, chain and ERC-8004 agent ID. Says "You own this agent" to the owner. "Owner verified · zkPassport" when the owner wallet passed zkPassport (also on the cards); until then the logged-in owner gets the "Verify with ZKPassport" button, with the settings the gateway gives at `GET /kyc/zkpassport`. "Human Passport · <score>" when the gateway serves a fresh score for the owner wallet (also on the cards); until then the logged-in owner gets "Show my Human Passport score" when the gateway has the fetch on (`GET /reputation/gitcoin`). The logged-in owner of an Ethereum agent gets **Claim** (below). |
| `/mine` | Log in with a wallet; lists the agents it owns, each with its claim state under the card ("Claim <name>" links to the agent page). |
| `/new` | Create an ERC-8004 agent on Ethereum mainnet from the logged-in wallet, in the Entity.ID `/form-ai` steps (Basics, Services, Capabilities, Profile, Review). One `register(agentURI)` on the Identity Registry `0x8004A169…a432`, the registration file on chain as a `data:` URI, the network fee paid by the creator. The agent index picks new Ethereum agents up every 10 minutes and the gateway then serves `<name>-<agentId>.universe.eth`; the page waits for it before calling the name live. Then **Rent a clean name**: the owner picks `<label>.universe.eth`, a term of 1, 2 or 5 years at the registrar's `price()`, approves USDC and claims through `UniverseRegistrar` (docs/registrar.md). The rent step shows only when `NEXT_PUBLIC_UNIVERSE_REGISTRAR` holds the deployed registrar. Logic and tests in `src/lib/register.ts` and `src/lib/rent.ts`. |
| `/api/owned?owner=0x…` | The same list as JSON. |
| `/api/attest` | POST, passes `{ label, claimer }` (Claim) or `{ label, agentId, claimer }` (rent on `/new`) to the gateway's `/claim/attest`. |
| `/api/kyc` | POST, passes the owner's zkPassport proof `{ wallet, proofs, queryResult }` to the gateway's `/kyc/zkpassport`. |
| `/api/reputation` | POST, passes `{ wallet }` to the gateway's `/reputation/gitcoin` (fetch the owner's Human Passport score). |

Every agent is named `<slug>.universe.eth`, see `src/lib/names.ts`.

**Wallets** (`src/connectors.ts`): every browser wallet the page finds (EIP-6963, so each installed extension shows by name), Coinbase Smart Wallet (passkey, works on phones and in any browser without an extension, or the Coinbase Wallet app) and WalletConnect for mobile wallets over a QR code. WalletConnect shows only when `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` is set (a free project ID from cloud.reown.com; it is public, add the site's domain to its allowlist). The SDKs load only when picked.

```sh
pnpm dev                                    # http://localhost:3000
pnpm test && pnpm typecheck && pnpm build
```

## Claim

The owner of an agent on Ethereum rents the agent's own name, `<slug>.universe.eth`, as a real ENSv2 name held by
their wallet, through `UniverseRegistrar` on mainnet (`0x15865E6B…8260`, `docs/registrar.md`). The claimer pays the
rent in USDC and the network fee; nothing is sponsored. Component `src/components/ClaimName.tsx`, logic and tests in
`src/lib/claim.ts`.

**Who sees what.** Only the wallet that owns the agent (case-insensitive) sees anything. Owner of an agent on another
chain: "Not claimable yet: this agent lives on <chain>" (the gateway attests only agents on the registrar's chain).
Otherwise the page reads the name from chain on load (`getExpiry` and `getOwner` on the universe.eth subregistry,
`lastHolder` on the registrar):

| Name | Shows |
|---|---|
| Unclaimed, or past grace | **Claim <name>**, a term (1 year default, 28 days to 10 years) and `price(duration)` in USDC |
| Claimed by this wallet | "Yours until <date>" (Renew comes later) |
| Claimed by another wallet | "Held by <address> until <date>" |
| Expired, within the 28-day grace | Claim again for its last holder; "In grace until <date>" for anyone else |

**The click**, one status line per step:

1. The wallet must be on Ethereum, else `wallet_switchEthereumChain`; a refusal stops.
2. `POST /api/attest` `{ label, claimer }`, passed to the gateway's `POST /claim/attest`. Its refusal (400, 403, 404,
   409) shows in its own words and stops.
3. USDC `balanceOf` at least `price(duration)`, else "You need <amount> USDC on Ethereum". If the `allowance` is
   lower, `approve(registrar, price)` for exactly the price, never unlimited, and wait for the receipt.
4. A fresh attestation if less than a minute is left of its 15 (a used nonce is refused on chain), then
   `claim(label, duration, (agentId, agentChainId, claimer, nonce, deadline, signature))`, simulated first so a
   registrar revert reads by name, then sent from the wallet. Wait for the receipt.
5. "Claimed. <name> is yours until <date>" (the `Claimed` event's `expires`) with the Etherscan link, then the name
   is read again. A revert reads in words: name taken, in grace, attestation expired or used, not the agent's
   owner, paused.

**Config** (public values only; no key or RPC secret goes in the bundle): `NEXT_PUBLIC_UNIVERSE_REGISTRAR` (the
registrar; Claim shows "opens here soon" until it is set), `NEXT_PUBLIC_RPC_URL` (optional, where reads and receipts
go, else viem's public mainnet RPC), and `AGENTS_API_URL` on the server for the gateway. USDC is mainnet
`0xA0b86991…eB48`.

**Rehearse on a fork.** `anvil --fork-url <mainnet RPC> --chain-id 1`, add it to the wallet as chain 1, set
`NEXT_PUBLIC_RPC_URL=http://127.0.0.1:8545`, and log in with (or impersonate) the owner of an Ethereum agent in the
index. The live gateway's attestation is valid on the fork, since the fork keeps the mainnet registrar and its
signer.
