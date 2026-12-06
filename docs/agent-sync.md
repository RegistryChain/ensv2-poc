# Agent index sync (Sepolia `entities`)

The gateway reads `EntityId.entities` on the Sepolia cluster (Kutaibah: "for this project consider the Sepolia.entities as
production"). Its Ethereum agents are kept equal to mainnet by `scripts/ops/` on the 8004-sync droplet.

## Sepolia `entities` refreshed from mainnet (2026-12-06, Kutaibah: "update the sepolia.entities to latest")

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

