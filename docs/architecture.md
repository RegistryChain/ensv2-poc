# How universe.eth works

## Flow

```mermaid
sequenceDiagram
  participant C as Client (viem, CCIP-Read on)
  participant UR as Universal Resolver<br/>0xeEeE…EeEe
  participant R as ENSv2 .eth registry
  participant ER as EntityResolver
  participant GW as Gateway (DigitalOcean)
  participant DB as Agent index (MongoDB, read-only)

  C->>UR: resolve(dnsEncode("minara-ai-6888.universe.eth"), text(node, "name"))
  UR->>R: findResolver: root -> .eth -> getResolver("universe")
  R-->>UR: EntityResolver (wildcard, ENSIP-10)
  UR->>ER: resolve(name, data)
  ER-->>UR: revert OffchainLookup(ER, [gateway url], resolve(name, data), resolveWithProof, extraData)
  UR->>GW: GET /{sender}/{data}.json (through the batch gateway)
  GW->>DB: the agent record for the slug, on a served chain
  DB-->>GW: stored record
  GW-->>UR: {"data": abi.encode(result, expires, sig)}
  UR->>ER: resolveWithProof(response, extraData)
  ER-->>UR: result (signature, signer set, expiry and sender checked)
  UR-->>C: "Minara AI"
```

The Universal Resolver doesn't send `multicall` to the resolver as one call, because the resolver doesn't report
ERC-7996 `RESOLVE_MULTICALL`; it splits a batch into one lookup per record. The gateway still answers `multicall`.

## Names (`gateway/src/names.ts`)

- `universe.eth` itself answers `POC_ROOT_ADDR` as its address.
- `<slug>.universe.eth` is looked up as `<slug>.<suffix>` for each suffix in `ENTITY_NAME_SUFFIXES`, in order;
  the first record that exists wins (wildcard, ENSIP-10).
- **Agents only, Ethereum mainnet only for now:** a name answers only when the record is an ERC-8004 agent whose
  `_agentKey` (`eip155:<chainId>:<agentId>`) is on a chain in `ENTITY_CHAIN_IDS` (default `1`). Any other name
  resolves empty, not as an error.
- **Clients only ever see `universe.eth` names.** `presentName` turns every record name in an answer
  (`id.entity`, `member-entity-id[i]`, `relationship-end-node-id[i]`) into `<slug>.universe.eth`. Other values
  (`url`, `avatar`, `description`) are served as stored. Store ids never leave the gateway.

## Gateway API

| Route | Answer |
|---|---|
| `GET /{sender}/{data}.json`, `POST /` | EIP-3668: `{ "data": abi.encode(result, expires, sig) }` |
| `GET /agents?q=&owner=&rich=&page=` | 24 agents per page: `name`, `ensName`, `owner`, `chainId`, `agentId`, `image` (https only), `description`, `ownerKyc` (`zkpassport` or `""`), `ownerReputationGitcoin` (the owner's fresh Human Passport score or `""`); one lookup each per page. `q` matches the name or the start of the slug (a full `<slug>.universe.eth` works too); `owner` is a wallet; `rich=1` keeps only agents with an https image (the site's default listing). The list uses the `agent_key` index. |
| `GET /agents/<slug>.universe.eth` | One agent, or 404 when the name doesn't resolve |
| `GET /kyc/zkpassport` | The zkPassport settings the site's verify button uses: `{ domain, scope, devMode, uniqueIdentifierType }`; 503 when verification is off |
| `POST /kyc/zkpassport` | Body `{ wallet, proofs, queryResult }` from the zkPassport button. 403 unless the proof's bound `user_address` is `wallet`, `verify()` passes against the query rebuilt here, and a unique identifier came back; then the wallet's row is upserted. 503 when verification is off |
| `GET /reputation/gitcoin` | `{ provider: "human-passport", maxAgeDays }`; 503 when the score fetch is off |
| `POST /reputation/gitcoin` | Body `{ wallet }`. 403 unless the wallet owns an agent the gateway serves. Fetches the wallet's Human Passport score and upserts `gitcoin` in its row; a score fetched today is answered from the store without calling the API. 502 when Human Passport fails or gives no score (nothing stored). 503 when the fetch is off |
| `GET /health` | `{ ok, signer, name }` |

## Contract-gateway agreement

| Item | Contract (`contracts/src/EntityResolver.sol`) | Gateway (`gateway/src`) |
|---|---|---|
| URL template | `urls[0]`, set by the owner: `https://<app>/{sender}/{data}.json` | `GET /:sender/:data.json` |
| HTTP | EIP-3668: the URL has `{data}`, so GET | GET, and `POST /` with `{ "sender", "data" }`; both answer `{ "data": "0x…" }` (`app.ts`) |
| `sender` | `address(this)` | URL path segment; the signature is bound to it |
| `callData` (ENSIP-10) | `abi.encodeWithSelector(resolve.selector /*0x9061b923*/, name, data)` | decoded with `resolve(bytes,bytes)`; `name` DNS-decoded (`names.ts`) |
| `callData` (legacy getters) | `msg.data` of `addr(bytes32)`, `addr(bytes32,uint256)`, `text(bytes32,string)`, `contenthash(bytes32)` | answered for `namehash(<label>.eth)` only; other nodes get empty values |
| Inner calls served | n/a | `addr`, `addr(coinType)`, `text`, `contenthash`, `multicall(bytes[])` (`resolve.ts`) |
| `callbackFunction` | `resolveWithProof(bytes,bytes)` = `0xf4d4d2f8` | n/a |
| `extraData` | `abi.encode(bytes callData, address(this))` | n/a |
| Response | decodes `(bytes result, uint64 expires, bytes sig)` | `encodeAbiParameters('bytes,uint64,bytes', [result, expires, sig])` (`signer.ts`) |
| Digest | `keccak256(abi.encodePacked(hex"1900", sender, uint64 expires, keccak256(callData), keccak256(result)))` | `makeSignatureHash` (same packing) |
| Signature | `ECDSA.recover(digest, sig)`: raw digest, no EIP-191, no chain id; the signer must be in `signers` | viem `sign({ hash: digest })` with `GATEWAY_V2_PRIVATE_KEY` |
| Expiry | rejects `expires < block.timestamp` | `expires = now + SIGNATURE_TTL_SECONDS` (default 3600) |
| Errors | `InvalidSigner(address)`, `WrongSender(address)`, `"SignatureVerifier: Signature expired"` | 400 for malformed or unsupported calldata, 500 for store errors. Unknown names aren't errors: they get empty values |
| Shared test vector | `test_sharedVector_gatewaySignatureVerifies` | `test/vector.test.ts` reproduces `test/vectors/sign.json` byte for byte |

## Records

| ENS record | Stored field | Notes |
|---|---|---|
| `text(node, key)` | `text(doc, key)` (`gateway/src/record/`) | public keys only; private and registrar keys answer `""`; name keys go through `presentName` |
| `addr(node)` | `addr["60"]` | the agent's wallet, else its owner; zero address when absent |
| `addr(node, coinType)` | `addr["<coinType>"]` (hex) | `0x` when absent |
| `contenthash(node)` | `contenthash` (hex) | `0x` when absent |
| `text(node, "owner-kyc")` | not in the agent record: the `agent-reputation` row of the record's `owner` | `zkpassport` when `zkpassport.verified` is true, else `""`. Overlaid on a copy of the record when asked for; a value stored in the agent index is ignored, and the index is never written. A reputation store that fails answers `""` |
| `text(node, "owner-reputation-gitcoin")` | not in the agent record: `gitcoin` in the `agent-reputation` row of the record's `owner` | the score as a plain decimal (at most 2 decimals) when `fetchedAt` is no older than `REPUTATION_MAX_AGE_DAYS`, else `""`. Same overlay rules as `owner-kyc` |

## Owner KYC label (zkPassport)

The owner of an agent proves with [zkPassport](https://zkpassport.id) that they hold a real passport or ID, and the
agent shows "Owner verified · zkPassport" (site) and `owner-kyc = zkpassport` (ENS text record).

- **Query:** nothing disclosed (no `.disclose()`, which would also disclose `document_type`). It binds the owner's
  wallet (`user_address`) and asks for the non-salted unique identifier, scoped to `ZKPASSPORT_SCOPE`.
- **Verification:** off chain, in the gateway (`gateway/src/kyc.ts`), with `@zkpassport/sdk` `verify()`. The query is
  rebuilt server-side, never taken from the client.
- **Storage:** one collection, `agent-reputation` (`REPUTATION_COLLECTION`) in `ENTITY_STORE_DB`, one row per wallet:

  ```json
  { "_id": "0x<lowercase wallet>", "zkpassport": { "verified": true, "verifiedAt": "YYYY-MM-DD", "idHash": "0x<sha256 of the unique identifier>" } }
  ```

  **Privacy rule:** never a name, birthdate, nationality, document number, MRZ or image; the proof carries none of
  them. `idHash` lets the same passport be recognised later without keeping the identifier. Written through its
  own connection (`REPUTATION_STORE_URL`, readWrite on this collection only); the agent-index user stays read-only.
- **Dev mode:** `ZKPASSPORT_DEV_MODE=true` accepts mock passports. Hackathon only: with it on, the label is not a
  real KYC.
- **Follow-up:** on-chain verification (zkPassport's Solidity verifier, `mode: "compressed-evm"` proofs) would make
  the label an on-chain attestation instead of the gateway's word.

## Owner Gitcoin score (Human Passport)

The agent shows its owner wallet's [Human Passport](https://passport.human.tech) (formerly Gitcoin Passport) score:
"Human Passport · 25.5" on the site and `owner-reputation-gitcoin = 25.5` as an ENS text record. Shown only, never
used to gate anything.

- **Source:** Human Passport Stamps API v2, `GET https://api.passport.xyz/v2/stamps/{scorer_id}/score/{address}` with
  `X-API-KEY` (`gateway/src/gitcoin.ts`). Only `score` is read; the stamps are dropped.
- **Fetch:** `POST /reputation/gitcoin { wallet }`, from the "Show my Human Passport score" button the logged-in
  owner sees on the agent page (site `/api/reputation`). Only wallets that own a served agent, at most one API call
  per wallet per day.
- **Storage:** the same `agent-reputation` row, next to the zkPassport status, through the same write connection:

  ```json
  { "_id": "0x<lowercase wallet>", "gitcoin": { "score": 25.5, "fetchedAt": "YYYY-MM-DD" } }
  ```

  Nothing else: no stamps, no address beyond the row's `_id`. Each source `$set`s its own sub-document, so one never
  overwrites the other.
- **Freshness:** a score older than `REPUTATION_MAX_AGE_DAYS` (30) is served as `""` until the owner fetches again.
- **Follow-up:** publishing the score on chain (Human Passport's onchain stamps) instead of the gateway's word.

## Environment (names only; values live in the DigitalOcean app)

`GATEWAY_V2_PRIVATE_KEY`, `ENTITY_STORE_URL` (read-only user), `ENTITY_STORE_DB`, `ENTITY_STORE_COLLECTION`
(`entities`), `POC_LABEL` (`universe`), `POC_ROOT_ADDR`, `POC_ROOT_RECORD` (optional), `ENTITY_NAME_SUFFIXES`,
`ENTITY_CHAIN_IDS` (`1`), `SIGNATURE_TTL_SECONDS` (3600), `PORT` (8080), `REPUTATION_STORE_URL` (readWrite on the
reputation collection only; unset = read through `ENTITY_STORE_URL`), `REPUTATION_COLLECTION` (`agent-reputation`),
`ZKPASSPORT_DOMAIN` (the site's domains, comma separated, main one first; unset = verification off), `ZKPASSPORT_SCOPE` (`universe.eth`),
`ZKPASSPORT_DEV_MODE` (`false`), `HUMAN_PASSPORT_API_KEY` (secret) and `HUMAN_PASSPORT_SCORER_ID` (both unset = score
fetch off; need `REPUTATION_STORE_URL`), `REPUTATION_MAX_AGE_DAYS` (30). See `gateway/.env.example`.

## Deployments

**Ethereum mainnet**

| | |
|---|---|
| ENSv2 `.eth` registry | `0xf60aba43E1f7F3DAB1186Ff03B561401C9Df85E2` |
| Universal Resolver | `0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe` |
| `universe.eth` resolver | `EntityResolver` [`0x2909C90C5B734AD9E0b71a321B6C1912172850a8`](https://etherscan.io/address/0x2909C90C5B734AD9E0b71a321B6C1912172850a8), Sourcify `exact_match` |
| Resolver owner | Safe `0x834163C217FF4dAeE028f27cEEb6a7fAB51B02b7` |
| Gateway URL | `https://ensv2-poc-gateway-gmttb.ondigitalocean.app/{sender}/{data}.json` |
| Gateway signer | `0xD76663b2A189893f077E7e4A544a6fa51810d504` |
| `universe.eth` address | `0x6719a70e3B9652d0Cd3D4Cd28A93556497e2bF96` |

**Sepolia (rehearsal):** the same bytecode at `0xE035728dFe816922826030E3D56868977A0A45Ef`, Sourcify
`exact_match`. `scripts/` holds the deploy helpers and the end-to-end checks A to E used there:
`verify-registry`, `e2e`, `tx`, and `rehearse` on a local Anvil fork.
