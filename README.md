# universe.eth

Every ERC-8004 agent on Ethereum gets an ENS name: `<agent>.universe.eth`. It's live on mainnet, on ENSv2.

- **Resolve it anywhere ENS works.** `minara-ai-6888.universe.eth` returns the agent's wallet, name, avatar and
  endpoints through any ENS client with CCIP-Read (viem, ethers, the ENS app).
- **Find your agents.** The site lists the agents, and after a wallet login it shows the ones that wallet owns.
- **Create one.** `/new` registers a new ERC-8004 agent on Ethereum from your wallet; once indexed it answers as
  `<name>-<agentId>.universe.eth`, and the owner can rent a clean `<label>.universe.eth` right after.
- **How it works:** one ENSIP-10 wildcard resolver on `universe.eth` sends every lookup to a signed CCIP-Read
  gateway, which answers from an index of ERC-8004 agents. No agent has to register anything first.

## Diagrams

<a href="docs/diagrams/universe-architecture.png"><img src="docs/diagrams/universe-architecture.png" alt="universe.eth architecture: ERC-8004 agents are indexed, every name resolves through one ENSv2 wildcard resolver and a signing CCIP-Read gateway, owners claim names and prove a human stands behind the agent" width="1000" /></a>

<a href="docs/diagrams/universe-uml-sequence.png"><img src="docs/diagrams/universe-uml-sequence.png" alt="universe.eth UML sequence: index, resolve a name, claim a name, verify the owner" width="1000" /></a>

Click a diagram for full size. Editable sources (open in excalidraw.com): [architecture](docs/diagrams/universe-architecture.excalidraw), [sequence](docs/diagrams/universe-uml-sequence.excalidraw).

| Folder | What |
|---|---|
| `contracts/` | `EntityResolver.sol`, the ENSIP-10 + EIP-3668 offchain resolver, and `UniverseRegistrar.sol`, the claim registrar, with Foundry tests |
| `gateway/` | CCIP-Read gateway: resolves `<agent>.universe.eth`, and lists agents at `/agents` |
| `site/` | Agent directory with search, wallet login (browser wallets, Coinbase Smart Wallet, WalletConnect), "your agents" and create an agent |
| `scripts/` | Deploy helpers and end-to-end checks through the Universal Resolver |
| `docs/` | `architecture.md`: flow, contract-gateway agreement, deployments. `registrar.md`: claiming a name. `agent-sync.md`: how the agent index stays current |

## Live

| | |
|---|---|
| Name | `universe.eth` (ENSv2, Ethereum mainnet) |
| Resolver | [`0x2909C90C5B734AD9E0b71a321B6C1912172850a8`](https://etherscan.io/address/0x2909C90C5B734AD9E0b71a321B6C1912172850a8), verified on [Sourcify](https://repo.sourcify.dev/1/0x2909C90C5B734AD9E0b71a321B6C1912172850a8) |
| Gateway | https://ensv2-poc-gateway-gmttb.ondigitalocean.app (`/health`, `/agents`) |
| Site | https://universe-eth.vercel.app (also https://ensv2-poc.vercel.app) |

Try it:

```ts
import { createPublicClient, http } from 'viem'
import { mainnet } from 'viem/chains'

const client = createPublicClient({ chain: mainnet, transport: http() })
await client.getEnsAddress({ name: 'minara-ai-6888.universe.eth' })      // 0xB27A…A138
await client.getEnsText({ name: 'minara-ai-6888.universe.eth', key: 'name' }) // "Minara AI"
```

## Claim (in progress)

`UniverseRegistrar` lets the owner of an agent rent `<agent>.universe.eth` as a real ENSv2 name for cents during
the hackathon (0.10 USDC a year, terms ending with `universe.eth` on 2027-07-04), paid to the team Safe, renewable,
with a 28-day grace. It mints only to the wallet that owns the agent: an
attestation signed by the universe.eth gateway signer (`POST /claim/attest`: the owner picks any free label that is not reserved for a brand, a DAO or a protected word), plus an on-chain `ownerOf` check for agents on Ethereum. The site's `/new` and each agent's page offer it. Live on mainnet at `0x15865E6B47930542f10789Dd86Bb32d4341f8260`; see `docs/registrar.md`.

## Build

```sh
pnpm install
pnpm build && pnpm test && pnpm typecheck
```

Contracts need [Foundry](https://book.getfoundry.sh/) (`forge`) on `PATH`. Secrets go only in environment
variables, never in a committed `.env`.

## Built at the hackathon

The code in this repo was committed during the event; the history starts on 2026-12-06 at 00:44 UTC. The
resolver builds on the ENS reference `OffchainResolver` (open source, see `contracts/README.md`). Two things of
ours existed before the event, and the code uses them:

- **The agent data:** our team's existing index of ERC-8004 agents (a MongoDB store). The gateway reads it with a
  read-only user and never writes.
- **The record key rules in `gateway/src/record/`:** adapted from our team's existing record-schema package and
  trimmed to what the gateway needs (which text keys exist, and which are public).
