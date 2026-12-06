# ENSv2 PoC: request/response flow and contract-gateway agreement

EID-801 (gateway) and EID-800 (contract), parent EID-799. Network: Sepolia, chain id 11155111.

## Flow

```mermaid
sequenceDiagram
  participant C as Client (viem, CCIP-Read on)
  participant UR as Universal Resolver V2<br/>0xeEeE…EeEe
  participant R as Root / .eth registry<br/>ETHRegistry 0xd4eb…a8b4
  participant ER as EntityResolver
  participant BG as Batch gateway (ENSIP-21)
  participant GW as V2 gateway (DigitalOcean)
  participant DB as MongoDB EntityId.entities

  C->>UR: resolve(dnsEncode("uni.eth"), text(node,"name"))
  UR->>R: findResolver: root -> .eth -> getResolver("uni")
  R-->>UR: EntityResolver (offset 0)
  UR->>ER: supportsInterface(0x9061b923) = true -> resolve(name, data)
  ER-->>UR: revert OffchainLookup(ER, [GW url], resolve(name,data), 0xf4d4d2f8, abi.encode(callData, ER))
  UR-->>C: revert OffchainLookup(UR, batch gateway urls, query(...), ...)
  C->>BG: (local "x-batch-gateway:true" in viem) one request per lookup
  BG->>GW: GET /{sender}/{data}.json
  GW->>DB: findOne({_id: "uniswap.dao.entity.id"})
  DB-->>GW: stored record (EID-163 plan D1)
  GW-->>BG: {"data": abi.encode(result, expires, sig)}
  C->>UR: callback with batch answers
  UR->>ER: resolveWithProof(response, extraData)
  ER-->>UR: result (signature, signer set, expiry, sender checked)
  UR-->>C: (result, resolver)
```

UR V2 does not send `multicall` to EntityResolver as one call, because the resolver does not report ERC-7996
`RESOLVE_MULTICALL`; it splits a batch into one lookup per record. The gateway still answers `multicall`.

## Name map (gateway only, EID-804)

A client of `uni.eth` never sees an `.entity.id` name. The gateway maps names both ways (`gateway/src/names.ts`):

Short names (Kutaibah, EID-799 and EID-804, 2026-12-06): `<slug>.uni.eth`, looked up under each suffix of
`ENTITY_NAME_SUFFIXES` in order, first existing record wins. **For now only ERC-8004 agents live under `uni.eth`:**
the list is `ai.entity.id` (the Sepolia store holds the 54,145 Ethereum-mainnet agents, EID-470). Serving
companies or DAOs later is a config change, e.g. `ai.entity.id,public.entity.id,dao.entity.id`.

**Mainnet only for now** (Kutaibah, EID-805, 2026-12-06): a short name answers only when the record is an ERC-8004
agent whose `_agentKey` (`eip155:<chainId>:<agentId>`) is on a chain in `ENTITY_CHAIN_IDS` (default `1`). Any other
record resolves empty. `GET /agents?q=&owner=&page=` and `GET /agents/<name>` list the same agents, public fields
only, for the site in `site/`; the list walks the `agent_key` index.

| Direction | Function | `POC_ROOT_RECORD` | `<slug>.<suffix>` | Anything else |
|---|---|---|---|---|
| Resolve: ENS name -> record `_id` | `recordIdsFor` + `store.getFirst` (one `$in` query) | `uni.eth` -> `uniswap.dao.entity.id` | `<slug>.uni.eth` -> `<slug>.ai.entity.id` (wildcard, ENSIP-10; with more suffixes listed, the first that exists) | not served: empty values |
| Present: `_id`-shaped value -> ENS name | `presentName` | `uniswap.dao.entity.id` -> `uni.eth` | `<slug>.<any listed suffix>` -> `<slug>.uni.eth` | unchanged |

`presentName` is applied to the `text` answers of the keys that carry an Entity.ID name: `id.entity` (the
record's own name), `member-entity-id[i]` and `relationship-end-node-id[i]`, alone or inside `multicall`. Every
other key is served as stored: `url`, `avatar` or `description` pointing at an entity.id website is a real
link, not a name. A name under a suffix that is not listed is served as stored, because no `*.uni.eth` name
resolves to it: with agents only, an agent's link to a company (`acme-robotics.public.entity.id`) stays as is. Known limit of short names: when the same slug exists under two
suffixes, `<slug>.uni.eth` answers for the first one only. The store is read-only and keeps its `.entity.id`
`_id`s: this is presentation only.

Changing the public name later = change `POC_LABEL` (and point the new `.eth` name at the same EntityResolver,
EID-802 "Changing the name later"), no data change.

## Agreement table

| Item | Contract (`contracts/src/EntityResolver.sol`) | Gateway (`gateway/src`) |
|---|---|---|
| URL template | `urls[0]` set by the owner, e.g. `https://<app>.ondigitalocean.app/{sender}/{data}.json` | `GET /:sender/:data.json` |
| HTTP | EIP-3668: URL has `{data}` -> GET | GET and `POST /` with `{ "sender", "data" }`; both answer `{ "data": "0x…" }` (`app.ts`) |
| `sender` | `address(this)` | URL path segment; the signature is bound to it |
| `callData` (ENSIP-10) | `abi.encodeWithSelector(resolve.selector /*0x9061b923*/, name, data)` | decoded with `resolve(bytes,bytes)`; `name` DNS-decoded (`names.ts`) |
| `callData` (legacy getters) | `msg.data` of `addr(bytes32)` `0x3b3b57de`, `addr(bytes32,uint256)` `0xf1cb7e06`, `text(bytes32,string)` `0x59d1d43c`, `contenthash(bytes32)` `0xbc1c58d1` | answered for `namehash(<label>.eth)` only; other nodes get empty values |
| Inner calls served | n/a | `addr`, `addr(coinType)`, `text`, `contenthash`, `multicall(bytes[])` (`resolve.ts`) |
| `callbackFunction` | `resolveWithProof(bytes,bytes)` = `0xf4d4d2f8` | n/a |
| `extraData` | `abi.encode(bytes callData, address(this))` | n/a |
| Response encoding | decodes `(bytes result, uint64 expires, bytes sig)` | `encodeAbiParameters('bytes,uint64,bytes', [result, expires, sig])` (`signer.ts`) |
| `result` | returned as `bytes` for `resolve`; raw for legacy getters | ABI-encoded return of the inner profile call |
| Digest | `keccak256(abi.encodePacked(hex"1900", sender, uint64 expires, keccak256(callData), keccak256(result)))` | `makeSignatureHash` (same packing) |
| Signature | `ECDSA.recover(digest, sig)`: raw digest, no EIP-191, no chain id; signer must be in `signers` | viem `sign({ hash: digest })` with `GATEWAY_V2_PRIVATE_KEY` (65 bytes r,s,v) |
| Expiry | rejects `expires < block.timestamp` | `expires = now + SIGNATURE_TTL_SECONDS` (default 3600) |
| Sender check | `WrongSender` if `extraData` names another resolver | n/a |
| CORS | n/a | `Access-Control-Allow-Origin: *`, GET/POST/OPTIONS |
| Errors | `InvalidSigner(address)`, `WrongSender(address)`, `"SignatureVerifier: Signature expired"` | 400 `{message}` for malformed or unsupported calldata; 500 for store errors (client may try the next URL). Unknown names are **not** errors: empty values |
| Shared test vector | `test_sharedVector_gatewaySignatureVerifies` | `test/vector.test.ts` reproduces `test/vectors/sign.json` byte for byte |

### Deviation from V1

The V1 DatabaseResolver (Blockful fork) recovers over `toEthSignedMessageHash(digest)` and the V1 gateway signs
with `personal_sign`. EntityResolver uses the ENS reference (`ensdomains/offchain-resolver` `SignatureVerifier`)
unchanged, so V1 and V2 signatures are not interchangeable. Chain id is not part of either digest. Decision:
EID-799 GATE 2.

## Data mapping (EntityId.entities, schema 1.1)

| ENS record | Stored field | Notes |
|---|---|---|
| `text(node, key)` | `text(doc, key)` from RC-MCP `@entityid/schema/record` (vendored, schema SHA-256 pinned) | public keys only; private and registrar keys answer `""`; name keys go through `presentName` (see Name map) |
| `addr(node)` | `addr["60"]` | zero address when absent |
| `addr(node, coinType)` | `addr["<coinType>"]` (hex) | `0x` when absent |
| `contenthash(node)` | `contenthash` (hex) | `0x` when absent |

The gateway never reads `entityresolverrecords` and never writes.

## Environment (names only; values in the DigitalOcean app)

`GATEWAY_V2_PRIVATE_KEY`, `ENTITY_STORE_URL` (read-only user), `ENTITY_STORE_DB` (`EntityId`),
`ENTITY_STORE_COLLECTION` (`entities`), `POC_LABEL` (`uni`), `POC_ROOT_RECORD`, `ENTITY_NAME_SUFFIXES`
(`ai.entity.id`), `ENTITY_CHAIN_IDS` (`1`), `SIGNATURE_TTL_SECONDS` (3600), `PORT` (8080). See `gateway/.env.example` and
`gateway/.do/app.yaml`.
