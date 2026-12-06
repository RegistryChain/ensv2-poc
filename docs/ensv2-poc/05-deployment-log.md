# ENSv2 PoC: deployment runbook and log (EID-802)

Sepolia only (chain id 11155111). Every transaction is approved on EID-799 before it is sent. Facts verified on
chain on 2026-12-06 (block ~12,279,000) against `ensdomains/contracts-v2@48b3e2d` (`PermissionedRegistry.sol`).

| Fact | Value |
|---|---|
| ETHRegistry (`.eth` PermissionedRegistry) | `0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4` |
| Universal Resolver V2 | `0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe` |
| Name | `uni.eth`, labelhash `0xde2d1a51640f78257713031680d1f306297d957426e912ab21317b9cc9495a41`, expiry 1985905140 (2032-12) |
| Owner / role holder | `0x848cE069f1f4F1A8f2A422eb2c849B5DE29Ef5fE` (EIP-7702 delegated EOA, code `0xef0100…`): `ROLE_SET_RESOLVER` + admin |
| RC Safe | `0x834163C217FF4dAeE028f27cEEb6a7fAB51B02b7`: no roles on `uni` today; owns EntityResolver |
| **Previous resolver (rollback target)** | `0x1cFD5DB82D10B7aF307D04F45543D8F60503b57c` (PermissionedResolver proxy; `addr` = `0x848c…F5fE`) |

## Before you start

- Gateway URL and signer address from EID-801 (DigitalOcean app). The URL goes in as `https://<app>/{sender}/{data}.json`.
- A Sepolia-funded deployer EOA (~0.01 ETH is plenty). It only pays gas; it gets no role and does not own the contract.
- `pnpm install`, `forge` on `PATH`, `SEPOLIA_RPC` set (default: publicnode).

## Rehearsal (no transactions)

```sh
pnpm --filter @ensv2-poc/contracts build
pnpm --filter @ensv2-poc/scripts rehearse
```

This forks Sepolia locally with Anvil. It runs every step below by impersonation, then e2e A–F through the real UR V2, then the rollback.
Result of 2026-12-06: **REHEARSAL PASS** (`evidence/fork-rehearsal-2026-12-06.txt`).

## Step 1: deploy EntityResolver

```sh
cd contracts
export RESOLVER_OWNER=0x834163C217FF4dAeE028f27cEEb6a7fAB51B02b7
export GATEWAY_URL='https://<app>.ondigitalocean.app/{sender}/{data}.json'
export GATEWAY_SIGNER=0x<signer from EID-801>
# simulate
forge script script/DeployEntityResolver.s.sol --rpc-url "$SEPOLIA_RPC" --sender <deployer address>
# send (after approval): key in the environment only
export DEPLOYER_PRIVATE_KEY=…   # never on the command line, never committed
forge script script/DeployEntityResolver.s.sol --rpc-url "$SEPOLIA_RPC" --broadcast
# optional: --verify with ETHERSCAN_API_KEY in the environment
```

## Step 2a: `0x848c…` grants ROLE_SET_RESOLVER on `uni` to the Safe

`pnpm --filter @ensv2-poc/scripts tx grant` prints the transaction and simulates it (2026-12-06: **eth_call OK**):

| Field | Value |
|---|---|
| from | `0x848cE069f1f4F1A8f2A422eb2c849B5DE29Ef5fE` |
| to | `0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4` |
| function | `grantRoles(uint256 anyId, uint256 roleBitmap, address account)` |
| args | `0xde2d1a51…9495a41`, `16777216` (`1<<24`), `0x834163C217FF4dAeE028f27cEEb6a7fAB51B02b7` |
| value | 0 |
| data | `0x7c300586de2d1a51640f78257713031680d1f306297d957426e912ab21317b9cc9495a410000000000000000000000000000000000000000000000000000000001000000000000000000000000000000834163c217ff4daee028f27ceeb6a7fab51b02b7` |

Send it from any wallet that accepts raw calldata. Check: `hasRoles(labelhash, 1<<24, Safe)` = true (`verify-registry` prints it).

## Step 2b: Safe sets the resolver

`RESOLVER_ADDRESS=0x… pnpm --filter @ensv2-poc/scripts tx set` prints and simulates it. It reverts until 2a is mined.
In Safe{Wallet} → Transaction Builder: to `0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4`,
`setResolver(uint256 anyId, address resolver)`, anyId `100493142143098454984252949605610911841689741843035684210355749191874670844481`
(the labelhash as a number), resolver `<EntityResolver>`. Threshold 1: any one owner signs and executes. Expect `ResolverUpdated(tokenId, resolver, Safe)`.

## Step 3: verify

```sh
RESOLVER_ADDRESS=0x… pnpm --filter @ensv2-poc/scripts verify-registry   # A: registry + UR.findResolver
RESOLVER_ADDRESS=0x… EXPECT_FILE=expect.json pnpm --filter @ensv2-poc/scripts e2e   # A–F
```

`expect.json` follows `scripts/expect.example.json`, with values read from the `EntityId.entities` documents.

## Rollback

`pnpm --filter @ensv2-poc/scripts tx rollback`: the Safe calls `setResolver(labelhash, 0x1cFD5DB82D10B7aF307D04F45543D8F60503b57c)`.
The previous records come back at once (rehearsed: `addr` = `0x848c…F5fE` again).

## Deployed resolver

| Field | Value |
|---|---|
| EntityResolver | [`0xE035728dFe816922826030E3D56868977A0A45Ef`](https://sepolia.etherscan.io/address/0xE035728dFe816922826030E3D56868977A0A45Ef) |
| Source | `main` @ `88148e5`, `contracts/src/EntityResolver.sol`; on-chain runtime and creation code equal the local build |
| Verified | [Sourcify `exact_match`](https://repo.sourcify.dev/11155111/0xE035728dFe816922826030E3D56868977A0A45Ef) (2026-12-06); Etherscan not submitted (no API key) |
| `owner()` | `0x834163C217FF4dAeE028f27cEEb6a7fAB51B02b7` (RC Safe) |
| `urls()` | `["https://ensv2-poc-gateway-gmttb.ondigitalocean.app/{sender}/{data}.json"]` |
| `signers(0xD76663b2A189893f077E7e4A544a6fa51810d504)` | `true` |
| `supportsInterface` | `true` for `0x01ffc9a7 0x9061b923 0x3b3b57de 0xf1cb7e06 0x59d1d43c 0xbc1c58d1`, `false` for `0xffffffff` |
| CCIP-Read check (direct, before setResolver) | `text(uni.eth, name)` = `Uniswap`; `addr(uni.eth)` = `0x1a9C…35BC`; `addr(948-kutaibah.uni.eth)` = `0x6aC5…8D52` |
| Previous resolver of `uni.eth` (rollback target) | `0x1cFD5DB82D10B7aF307D04F45543D8F60503b57c` |

Gas: the deploy used 9,262,249 gas (`eth_estimateGas` before the send: 9,336,926).

## Log

| Step | Tx hash | Block | Explorer | By | Approved on EID-799 |
|---|---|---|---|---|---|
| 1 deploy | `0xe09bc02ba8ea64de9e69742bba9b6d773d4fe580a354a285e2346ef77f948d7d` | 12,280,916 (2026-12-06 07:24 UTC) | [tx](https://sepolia.etherscan.io/tx/0xe09bc02ba8ea64de9e69742bba9b6d773d4fe580a354a285e2346ef77f948d7d) | Kutaibah, `0x848c…F5fE` (nonce 106), `forge script --broadcast --browser` | request: EID-799 comment `01a24a01`; sent by Kutaibah after a dry run, on EID-802 |
| 2a grantRoles | `0x4254f1364bc8139f0209964e0182b8201abf1beb52c7362bba044e5718a69329` | 12,280,939 (2026-12-06 07:28 UTC) | [tx](https://sepolia.etherscan.io/tx/0x4254f1364bc8139f0209964e0182b8201abf1beb52c7362bba044e5718a69329) | Kutaibah, `0x848c…F5fE`, `cast send --browser` | request: EID-799 comment (2a); sent by Kutaibah, on EID-802 |
| 2b setResolver | `0xb1a37b99ca18386de0edd83f528642b8906e35b117424d10901954b6d6dac118` | 12,280,954 (2026-12-06 07:32 UTC) | [tx](https://sepolia.etherscan.io/tx/0xb1a37b99ca18386de0edd83f528642b8906e35b117424d10901954b6d6dac118) | RC Safe, executed by owner `0x848c…F5fE` (`execTransaction`, Safe nonce 24, `cast send --browser`) | request: EID-799 comment (2b); sent by Kutaibah, on EID-802 |
| 3 verify | n/a | read at 12,280,957 | [evidence](evidence/eid-802-step3-2026-12-06.txt) | Ops (read-only) | n/a |

### Step 2a effects (read on chain after block 12,280,939)

- `EACRolesChanged(resource 0xde2d…9c00000000, Safe, old 0, new 1<<24)`: the Safe gained `ROLE_SET_RESOLVER` only.
  `hasRoles(uni, 1<<24, Safe)` = true; `hasRoles(uni, 1<<152 /*SET_RESOLVER admin*/, Safe)` = false.
- `0x848c…F5fE` keeps ownership (`getOwner(uni)`), `ROLE_SET_RESOLVER` and its admin role.
- **Token regenerated** (expected ENSv2 behaviour on a role change): `TokenRegenerated(old …9c00000000, new …9c00000001)`,
  i.e. ERC-1155 burn of the old token id and mint of the new one to `0x848c…`. The resource id is unchanged
  (`getResource(uni)` = `…816832`), so roles and records stay. The current token id is
  `100493142143098454984252949605610911841689741843035684210355749191871293816833` (`0xde2d…9c00000001`). Calls that take `anyId` (setResolver, rollback) keep using the labelhash and are unaffected;
  `ResolverUpdated` in step 2b will carry the new token id.

### Step 2b and 3 results

- 2b receipt: `ResolverUpdated(tokenId 0xde2d…9c00000001, resolver 0xE035…45Ef, sender Safe)` and Safe `ExecutionSuccess`.
- `ETHRegistry.getResolver("uni")` = `0xE035728dFe816922826030E3D56868977A0A45Ef`.
- `UR.findResolver(0x03756e690365746800)` = (`0xE035…45Ef`, node `0xc44f133e6a0785c89ed8a1c8652b9f02221b6590bc0f1453f4e54bdd79e54439`, offset `0`).
- UR V2 with CCIP-Read: `uni.eth` addr `0x1a9C8182C09F50C8318d769245beA52c32BE35BC`, `text(name)` `Uniswap`;
  `948-kutaibah.uni.eth` addr `0x6aC53321FC7a8f08248ada8ff7C63F4412648D52`, `text(name)` `948 kutaibah Venture`;
  V1 `new-test-venture.testnet.entity.id` unchanged (addr `0x848c…F5fE`, `text(name)` `new-test Venture`).
- Rollback, if ever needed: `pnpm --filter @ensv2-poc/scripts tx rollback` (Safe `setResolver(labelhash("uni"), 0x1cFD5DB82D10B7aF307D04F45543D8F60503b57c)`).

## Mainnet: `universe.eth` (Kutaibah, 2026-12-06)

Scope extension asked by Kutaibah on EID-802 after the Sepolia run: same contract on Ethereum mainnet for `universe.eth`,
pointed at the **existing** DO gateway, which keeps reading the Sepolia `EntityId.entities` store; the gateway's `POC_LABEL`
switches from `uni` to `universe` once the name points at the resolver. No second gateway, no new signer key.

| Fact (mainnet, chain id 1) | Value |
|---|---|
| ETHRegistry (ENSv2, [docs](https://docs.ens.domains/learn/deployments)) | `0xf60aba43E1f7F3DAB1186Ff03B561401C9Df85E2` (RootRegistry `0x2553c09bE6447BeFfdB86FA622ad41fB8f77A91e`) |
| Universal Resolver | proxy `0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe`; docs list UniversalResolverV2 `0x06fdd07f007adac667177b46ab2eb9a75132cfd5` |
| Name | `universe.eth`, labelhash `0x62e8085dc65e4391951b180361573ff45f4355815c056727aa4846eb1fad216e`, expiry 1814722056 (2027-07-04) |
| Owner / role holder | `0x9244B806744709D9C607a5E98E8F553d2467418A` (EOA, Kutaibah's partner): `ROLE_SET_RESOLVER` + admin |
| RC Safe on mainnet | `0x834163C217FF4dAeE028f27cEEb6a7fAB51B02b7`, Safe 1.4.1, **4 owners, threshold 2**; no roles on `universe` |
| **Previous resolver (rollback target)** | `0x3d41D9CE30C2D18fc34D26D0314537E4303325f8` (PermissionedResolver proxy; `addr` = `0x6719a70e3B9652d0Cd3D4Cd28A93556497e2bF96`) |

| Field | Value |
|---|---|
| EntityResolver | [`0x2909C90C5B734AD9E0b71a321B6C1912172850a8`](https://etherscan.io/address/0x2909C90C5B734AD9E0b71a321B6C1912172850a8) |
| Source | creation calldata byte-identical to the Sepolia deploy (keccak `0xd67d0eca…65bae0cc`); runtime code equals Sepolia `0xE035…45Ef` |
| Verified | [Sourcify `exact_match`](https://repo.sourcify.dev/1/0x2909C90C5B734AD9E0b71a321B6C1912172850a8) (2026-12-06) |
| `owner()` / `urls()` / signer | mainnet RC Safe / same DO gateway URL / `0xD76663b2A189893f077E7e4A544a6fa51810d504` = true |
| `supportsInterface` | `true` for the six ids |
| CCIP-Read check (direct, gateway still on `uni`) | `text(uni.eth, name)` = `Uniswap` (signature accepted on mainnet); `text(universe.eth, name)` = `""` until the `POC_LABEL` switch |

| Step | Tx hash | Block | Explorer | By | Approved |
|---|---|---|---|---|---|
| M1 deploy | `0x13e23740d68ac3f0a55c40abe6c34ccbb9a88379b78325b265873ccdccd57fbc` | 26,569,745 (2026-12-06 07:44 UTC) | [tx](https://etherscan.io/tx/0x13e23740d68ac3f0a55c40abe6c34ccbb9a88379b78325b265873ccdccd57fbc) | Kutaibah, `0x848c…F5fE` (nonce 130), `cast send --create --browser`; gas 1,400,577 | Kutaibah on EID-802 ("go ahead and deploy") |
| M2 setResolver | `0x82f63a176ad3ca8ef95c3087cd9db251c72e19e334c87d268ef422e06e3b25dc` | 26,569,855 (2026-12-06 08:07 UTC) | [tx](https://etherscan.io/tx/0x82f63a176ad3ca8ef95c3087cd9db251c72e19e334c87d268ef422e06e3b25dc) | `0x9244…418A` (partner); `ResolverUpdated(…, 0x2909…50a8, 0x9244…418A)` | Kutaibah on EID-802 (partner sends) |
| M3 gateway switch (DO app `beda678e…`) | n/a | deployment `14191aa5` ACTIVE 2026-12-06 08:23 UTC | [PR #9](https://github.com/RegistryChain/ensv2-poc/pull/9) | Ops: image `dc99f44`, `POC_LABEL=universe`, `POC_ROOT_ADDR=0x6719…bF96`, `ENTITY_NAME_SUFFIXES=ai.entity.id`, `POC_ROOT_RECORD` removed | Kutaibah on EID-802 |
| M4 verify | n/a | read at 26,569,935 | [evidence](evidence/eid-802-mainnet-universe-2026-12-06.txt) | Ops (read-only) | n/a |

M2 calldata: `0xbc7b6d6262e8085dc65e4391951b180361573ff45f4355815c056727aa4846eb1fad216e0000000000000000000000002909c90c5b734ad9e0b71a321b6c1912172850a8`
(to `0xf60aba43…85E2`, value 0; `eth_call` from `0x9244…` OK at block 26,569,751). Rollback: same call with `0x3d41D9CE30C2D18fc34D26D0314537E4303325f8`.

### Mainnet result (M4)

- `ETHRegistry.getResolver("universe")` and both `findResolver` (proxy `0xeEeE…EeEe`, UniversalResolverV2 `0x06fd…cfd5`) = `0x2909…50a8`.
- `universe.eth` → `addr` `0x6719a70e3B9652d0Cd3D4Cd28A93556497e2bF96` (`POC_ROOT_ADDR`), texts empty.
- Agents as `<slug>.universe.eth` → record `<slug>.ai.entity.id` (agents only), e.g. `entityid-31853.universe.eth` → `name` `EntityID`,
  `addr` `0x6719…bF96`; `agent-6888.universe.eth` → `Minara AI`, `addr` `0xB27A…A138`. `id.entity` is presented as `<slug>.universe.eth`.
- Not served (empty): `<slug>.ai.universe.eth`, companies (`acme-robotics.universe.eth`).
- Side effect: the gateway serves one label, so Sepolia `uni.eth` now answers empty records.

### Sepolia `entities` refreshed from mainnet (2026-12-06, Kutaibah: "update the sepolia.entities to latest")

The Sepolia `EntityId.entities` was a one-off backfill of 2026-12-03 (54,145 Ethereum agents, no `agent-wallet` key), so
`<slug>.universe.eth` served three-day-old agents. Ops mirrored the Ethereum-mainnet agents from the mainnet `entities`
(current: the `entity-migrate tail --network mainnet` container on the 8004-sync droplet) with
`scripts/ops/sync-sepolia-agents.mjs`, run on the droplet with the existing `entity-migrate` writer credentials.

| | Before | Dry run | After (re-run of the dry run) |
|---|---|---|---|
| Ethereum agents on Sepolia | 54,145 | 2,717 new, 3,618 renamed, 50,527 changed, 0 Sepolia-only, 0 claimed | 56,862, identical to mainnet (0 differences) |
| Agents with `agent-wallet` | 0 | | 25,615 |

- Backup of every replaced or deleted document: droplet `/opt/8004/backups/eid-802/sepolia-entities-agents-before-2026-12-06T08-55-47-044Z.json` (54,145 docs, 96 MB).
- Non-agent Sepolia records (`uniswap.dao.entity.id`, public test records) untouched.
- `addr["60"]` = agent wallet, else owner (8004-sync writer rule; mainnet: 25,615 wallet, 31,247 owner, 0 exceptions), so
  `<slug>.universe.eth` resolves to the agent wallet with the owner as fallback; no gateway change.
- Renamed agents now resolve under their named id only, e.g. `minara-ai-6888.universe.eth` (was `agent-6888`).
- Mainnet check at block 26,570,244 through both Universal Resolvers: `silverback-13026.universe.eth` → wallet
  `0xD344…1794` (owner `0x3273…80f7`); `agent-9999.universe.eth` (no wallet) → owner `0xdDf9…DE26`;
  `normie-5295-dope-56859.universe.eth` (newest agent) → `0xde15…D336`; `agent-6888.universe.eth` → empty.
- Kept current since 2026-12-06 09:39 UTC (Kutaibah: option 1; "for this project consider the Sepolia.entities as
  production"): cron `/etc/cron.d/8004-sepolia-agents` on the 8004-sync droplet runs
  `/opt/8004/eid-802/sync-sepolia-agents.sh` (files: `scripts/ops/`):
  - `incremental` every 10 min (`9-59/10`): the agents named in mainnet `entity_changes` after the checkpoint
    (`/opt/8004/eid-802/state/checkpoint.json`); a run takes about 6 s.
  - `full` daily at 05:50 UTC: compares all ~57k Ethereum agents and fixes any drift (about 1 min when in sync).
  - Log `/var/log/8004-sepolia-agents.log` (one JSON line per run); backups of replaced documents in
    `/opt/8004/backups/eid-802`, kept 14 days. Same rules as the one-off copy; Sepolia-only and non-agent records untouched.
  - First runs: 09:32 incremental (2 new), 09:33 full dry run (56,864 identical), 09:39 first cron run (2 new, 2 changed).
  - Stop: `rm /etc/cron.d/8004-sepolia-agents`. Dry run: `APPLY=false /opt/8004/eid-802/sync-sepolia-agents.sh full`.

