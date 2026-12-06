# ensv2-poc

ENSv2 offchain resolver proof of concept for Entity.ID (EID-799): an ENSIP-10 + EIP-3668 resolver on Sepolia, a CCIP-Read gateway on the entity store, and end-to-end tests through the Universal Resolver V2.

| Folder | What |
|---|---|
| `contracts/` | `EntityResolver.sol` and Foundry tests |
| `gateway/` | V2 CCIP-Read gateway |
| `site/` | Agents directory with wallet login and "your agents"; reads the Entity.ID API (EID-805) |
| `scripts/` | deploy and e2e scripts |
| `docs/ensv2-poc/` | investigation, flow, results |

Each folder is a pnpm workspace package, so it can be lifted into our product repos as is.

```sh
pnpm install
pnpm build && pnpm test && pnpm typecheck
```

Contracts need [Foundry](https://book.getfoundry.sh/) (`forge`) on `PATH`. Testnet only; secrets only through environment variables, never a committed `.env`.
