# UniverseRegistrar: claim `<slug>.universe.eth`

`contracts/src/UniverseRegistrar.sol` rents `<slug>.universe.eth` as a real ENSv2 name to the owner of the matching
ERC-8004 agent. Rent is pro-rated per year, term 28 days to 1 year (10 years in the first deployment), with a 28-day grace for the last holder. Every
payment goes straight from the payer to the RC Safe (decision 0044, EID-807).

## Hackathon period

`universe.eth` is not renewed for the hackathon (Kutaibah, EID-806, 2026-12-06): it lapses on 2027-07-04 17:27 UTC in
the `.eth` registry, and every name under it stops resolving then. Until then a name costs cents:

| `pricePerYear` | 365 days | Whole remaining period from 2026-12-06 (~210 days) | 28 days |
|---|---|---|---|
| `100000` (0.10 USDC, hackathon) | 0.10 USDC | ~0.0575 USDC | 0.007671 USDC |
| `8000000` (8 USDC, ENS default, afterwards) | 8 USDC | ~4.60 USDC | 0.613698 USDC |

The RC Safe sets the price with `setPricePerYear` on the deployed registrar; no redeploy. Hackathon price, one Safe
transaction to `0x15865E6B47930542f10789Dd86Bb32d4341f8260`, value 0, data
`0xf4309ad200000000000000000000000000000000000000000000000000000000000186a0` (`setPricePerYear(100000)`, about 30k
gas, rehearsed on a mainnet fork on 2026-12-06). The deployed contract caps
terms at 10 years (the next one at 1 year), not at the parent's expiry, so the cap is in the site: `/new` offers "Until 2027-07-04" (the whole
remaining period, the default) or 28 days, reading `universe.eth`'s expiry live through the subregistry's
`getParent()`. A wallet calling `claim` directly can still buy past 2027-07-04; at 0.10 USDC a year the most it can
overpay is under 1 USDC, for months that will not resolve.

## Flow

```mermaid
sequenceDiagram
  participant W as Agent owner (wallet)
  participant API as universe.eth gateway (attestation)
  participant USDC
  participant UR as UniverseRegistrar
  participant ID as ERC-8004 Identity Registry
  participant SR as universe.eth subregistry (PermissionedRegistry)

  W->>API: attest(label, claimer = W)
  API-->>W: Claim{label, agentId, agentChainId, claimer, nonce, deadline} + signature
  W->>USDC: approve(UR, price(duration))
  W->>UR: claim(label, duration, attestation)
  UR->>UR: label rule, term, signer, deadline, claimer == msg.sender, nonce unused
  UR->>ID: ownerOf(agentId) == W (only when agentChainId == this chain)
  UR->>SR: getExpiry(labelhash): free, or in grace and W is the last holder
  UR->>USDC: transferFrom(W, RC Safe, price)
  UR->>SR: register(label, W, no subregistry, EntityResolver, holder roles, now + duration)
```

After the claim the name still resolves through `EntityResolver`, so the agent's records answer with no extra
transaction. The holder can later point it at their own resolver or give it a subregistry.

## ABI

| Function | Who | What |
|---|---|---|
| `claim(string label, uint64 duration, Attestation att) returns (uint64 expires)` | agent owner | Rent a free name, or re-claim your own within grace |
| `renew(string label, uint64 duration, Attestation att) returns (uint64 expires)` | holder | Extend from the current expiry, live or within grace; the result may be at most 1 year ahead |
| `price(uint64 duration) view` | | `pricePerYear * duration / 365 days` (USDC, 6 decimals; at 0.10 USDC a year, 365 days = 100,000, 28 days = 7,671) |
| `claimDigest(string label, Attestation att) view` | | EIP-712 digest the signer signs |
| `validLabel(string label) pure` | | `[a-z0-9-]`, 5 to 63 bytes, no hyphen at either end |
| `lastHolder(bytes32 labelhash) view` | | The holder, or the last one once expired: `latestOwnerOf` on the registry, so it follows transfers. Who may act during grace |
| `setPricePerYear`, `setBeneficiary`, `setSigner(address,bool)`, `setDefaultResolver`, `setIdentityRegistry`, `pause`, `unpause` | owner (RC Safe) | One event each (`PricePerYearChanged`, `BeneficiaryChanged`, `SignerChanged`, `DefaultResolverChanged`, `IdentityRegistryChanged`, `Paused`, `Unpaused`) |

`Attestation` is `(uint256 agentId, uint256 agentChainId, address claimer, uint256 nonce, uint64 deadline, bytes signature)`.
Events: `Claimed` and `Renewed`, both `(bytes32 indexed labelhash, string label, address indexed owner,
uint256 indexed agentId, uint256 agentChainId, uint64 expires, uint256 paid)`.

Rules, in order: paused? label rule (claim only), term 28 days to 365 days, `deadline >= now`, `claimer == msg.sender`,
nonce unused, signer trusted (then the nonce is spent), `ownerOf(agentId) == msg.sender` when `agentChainId` is this
chain. Claim: the name must be unregistered, or expired past grace, or expired within grace with the caller as last
holder. Renew: the name must be live or within grace, and the caller must be the last holder. Renew re-checks agent
ownership, so after an agent is sold the old holder cannot renew and the name returns to the new owner once grace ends.

## Attestation (EIP-712)

- Domain: `name = "UniverseRegistrar"`, `version = "1"`, `chainId`, `verifyingContract = <registrar>`.
- Type: `Claim(string label,uint256 agentId,uint256 agentChainId,address claimer,uint256 nonce,uint64 deadline)`.
- `test_claimDigest_matchesEip712` pins the layout. The signer is the universe.eth gateway signer, a key held by the gateway and
  set with `setSigner`; it is not the CCIP-Read gateway key.

**Endpoint.** `POST /claim/attest` on the universe.eth gateway answers
`{ label, attestation: { agentId, agentChainId, claimer, nonce, deadline, signature } }` (`gateway/src/claim.ts`). It
is off (503) until both `ATTESTATION_SIGNER_PRIVATE_KEY` and `UNIVERSE_REGISTRAR` are set; the key must not be the
CCIP-Read key, and its address is what the RC Safe adds with `setSigner`. Nonce: 32 random bytes; deadline: now + 15
minutes (`ATTESTATION_TTL_SECONDS`). Two bodies:

- **Claim** (EID-811), body `{ label, claimer }`: the directory's Claim button. The gateway looks up the agent the
  index serves as `<label>.universe.eth` (the same lookup as `GET /agents/<label>.universe.eth`, agents first) and
  signs its `agentId` only when `claimer` is the agent's owner in the index. 404 when no agent has that name, 403
  when `claimer` is not its owner, 409 when the agent is on another chain than the registrar.
- **Rent a clean name** (Kutaibah, EID-809, 2026-12-06), body `{ label, agentId, claimer }`: the owner picks any
  label the registrar accepts, another agent's index name included (owner's call, 2026-12-06: first to claim gets
  it). The site's agent page and `/new` both use this path.
- **Reserved names** (both ways in): the gateway never signs a label in `gateway/data/reserved.tsv` (409 with the
  reason; `GET /claim/reserved/<label>` tells the site before the claim). `dao` (about 1,000, from our DAO list) waits
  for a claim from the DAO's own address, `brand` (about 87,000, Tranco top-100k sites) for DNS verification of the
  brand's domain; both are planned. `protected` (about 9,300: countries, organisations, regulated words, system names)
  is never claimable. Rebuild with `gateway/scripts/build-reserved.py` (sources in its header).
  The endpoint does not check ownership here, because a just-created agent may not be in the index yet.

Either way only agents on the registrar's chain are attested, and the registrar checks `ownerOf(agentId) == claimer`
on chain itself, so a stale index can refuse a claim but never let the wrong wallet through.

`test/vectors/claim.json` (`pnpm --filter @ensv2-poc/gateway vector:claim`) is an endpoint answer that
`test_sharedVector_gatewayAttestationClaims` claims with on a registrar deployed at the vector's address.

## Roles

| Where | Who | Roles |
|---|---|---|
| `UniverseRegistrar` | RC Safe | `owner` and `beneficiary`, from the constructor. The deployer key holds nothing. |
| universe.eth subregistry, root | `UniverseRegistrar` | `ROLE_REGISTRAR` (`1 << 0`), `ROLE_RENEW` (`1 << 16`) |
| universe.eth subregistry, root | RC Safe (target) | the admin roles, so the Safe can revoke or replace the registrar |
| `<slug>.universe.eth` | holder | `ROLE_SET_RESOLVER`, `ROLE_SET_SUBREGISTRY`, both admin roles and `ROLE_CAN_TRANSFER_ADMIN` (`HOLDER_ROLES`). Never renew or unregister: only the registrar extends a name, so it comes back when its term ends. The first deployment gave no transfer role. |

## Ownership: an emancipated registry

Owner's rule (2026-12-07): a minted name is the holder's, fully, until it expires, and only until then. ENS calls a
registry *emancipated* when no account holds a root role that can take back or redirect a name
(`RegistryRolesLib.UNEMANCIPATED_ROLE_BITMAP`: unregister, set resolver, set subregistry, their admin roles, and
can-transfer admin). The live registry checks it with `isEmancipated()` and refuses `safeTransferFrom` until it is
true. Today it is false: the RC Safe holds every root role.

`contracts/script/EmancipateUniverse.s.sol` builds the RC Safe batch (Safe Transaction Builder file
`docs/safe/universe-emancipate.json`, a draft until the new registrar is deployed):

1. Each claimed name (`ethglobal`, `entityid`, `speak5-50800`): `unregister`, then `register` again to the same holder
   with the same expiry, resolver and subregistry and the new holder roles. Admin roles on a name can only be given at
   registration, so this is the only way to make the existing names transferable.
2. `revokeRootRoles(REGISTRAR | RENEW, old registrar)`, `grantRootRoles(REGISTRAR | RENEW, new registrar)`.
3. `revokeRootRoles(…, RC Safe)`: the Safe gives up for good unregister, set resolver, set subregistry (with their
   admin roles), can-transfer admin, and upgrade (with its admin; the registry code can never change). It keeps
   register, renew and their admin roles: it can still stop renewals, swap the registrar, and take back a name once
   it has expired.

`contracts/test/EmancipateUniverse.fork.t.sol` replays the batch on a mainnet fork against the live registry code
(`MAINNET_RPC_URL=… forge test --match-path test/EmancipateUniverse.fork.t.sol`): the registry is emancipated, the
claimed names keep holder, expiry and resolver and can move, the Safe can no longer take a name or regain a role, a
new claim can be transferred, the holder cannot extend it on the registry, and after expiry plus grace someone else
can claim it.

Going live is two signatures: any wallet deploys the new registrar (the constructor makes the RC Safe its owner), then
the Safe signs the batch, rebuilt for the real address (`NEW_REGISTRAR=<address>`). The batch itself takes every role
from the old registrar, so it needs no pause; `UNIVERSE_REGISTRAR` and the site's registrar address switch with it.
A name claimed through the old registrar after the batch is built keeps working but cannot be transferred; add it to
`labels()` if that matters. Not in the batch: the wallet holding `universe.eth` (`0x9244…418A`) still has set-subregistry on its `.eth`
token and could swap the whole registry; it must give that up too (and renew `universe.eth`, every name lapses with
it), or move `universe.eth` to the Safe first.

`contracts/vendor/ens-contracts-v2/` (unit tests) is older than the live registry: it has no emancipation check, so
transfers there work without it. The fork test is the one that matters for ownership.

## Mainnet

| | |
|---|---|
| ENSv2 `.eth` registry | `0xf60aba43E1f7F3DAB1186Ff03B561401C9Df85E2` |
| Universal Resolver | `0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe` |
| USDC | `0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48` |
| ERC-8004 Identity Registry | `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432` |
| RC Safe (owner, beneficiary) | `0x834163C217FF4dAeE028f27cEEb6a7fAB51B02b7` |
| Default resolver | `EntityResolver` `0x2909C90C5B734AD9E0b71a321B6C1912172850a8` |
| ENS `VerifiableFactory` | `0x77510ba162dfeA3d8989E3f0928a691B345730D2` |
| ENS `UserRegistry` implementation | `0xC927bCaA77cd7bE283518760896Be0CF3Cfbe08d` (Sourcify exact match) |
| universe.eth subregistry | `UserRegistry` proxy `0x4182bF644630131B6142f370427330ea943fe09d`, root roles held by the RC Safe; created and set on 2026-12-06 (txs `0xa240b9d3…6b62`, `0xcf86541b…3a4c`) |
| UniverseRegistrar | `0x15865E6B47930542f10789Dd86Bb32d4341f8260`, Sourcify exact match; deployed 2026-12-06 with no signer (tx `0x8937b7aa…8580`). Needs the Safe batch (`setParent`, `grantRootRoles(0x10001, registrar)`) and `setSigner` before claims work |

`universe.eth` itself expires on 2027-07-04 in the `.eth` registry and is not renewed for the hackathon; see
[Hackathon period](#hackathon-period).

## Deploy

1. Create the subregistry the way ENSv2 mainnet does for every migrated name: a `UserRegistry` proxy from the ENS
   `VerifiableFactory`, initialised with every root role and its admin granted to the RC Safe. The mainnet
   implementation takes `initialize((address account, uint256 roleBitmap)[] grants)`, not the
   `initialize(address, uint256)` of contracts-v2@48b3e2d vendored here. Wire it to `universe.eth` with three calls:

   | # | From | To | Call | Gas |
   |---|---|---|---|---|
   | 1a | `universe.eth` owner | `VerifiableFactory` | `deployProxy(UserRegistryImpl, keccak256("universe.eth subregistry"), initialize([(RC Safe, 0x1111…1111)]))` | 202k |
   | 1b | `universe.eth` owner | `.eth` registry | `setSubregistry(labelhash("universe"), <proxy>)` (it holds `ROLE_SET_SUBREGISTRY` on the name) | 40k |
   | 1c | RC Safe | `<proxy>` | `setParent(<.eth registry>, "universe")`, can be batched with step 3 | 81k |

   The proxy address is `predictProxyAddress(<sender of 1a>, salt)`. The resolver on `universe.eth` does not change,
   so unclaimed `<slug>.universe.eth` keeps resolving through `EntityResolver`. Rehearse all of it, plus the
   registrar deploy, the role grant and one claim, on a mainnet fork with
   `pnpm --filter @ensv2-poc/scripts rehearse-subregistry` (`MAINNET_RPC` or `INFURA_KEY` in the environment).
2. Deploy the registrar (simulate first, then add `--broadcast` with `DEPLOYER_PRIVATE_KEY` in the environment):

   ```sh
   cd contracts
   UNIVERSE_SUBREGISTRY=0x… ATTESTATION_SIGNER=0x… \
     forge script script/DeployUniverseRegistrar.s.sol --rpc-url "$RPC" --sender <deployer>
   ```

   Mainnet defaults for `RC_SAFE`, `USDC`, `IDENTITY_REGISTRY`, `DEFAULT_RESOLVER` and `PRICE_PER_YEAR` are in the
   script header. A simulation against mainnet on 2026-12-06 used about 2.55M gas.
3. The subregistry admin grants the registrar its roles, one approved transaction:
   `grantRootRoles(0x10001, <registrar>)` (`ROLE_REGISTRAR | ROLE_RENEW`).
4. Check: `owner()` and `beneficiary()` return the RC Safe; `hasRootRoles(0x10001, <registrar>)` is true on the
   subregistry; the deployer has no roles on either.

## Claim with `cast`

```sh
REG=0x15865E6B47930542f10789Dd86Bb32d4341f8260; LABEL=acme-ops; DURATION=2419200   # 28 days, ends before universe.eth
PRICE=$(cast call $REG "price(uint64)(uint256)" $DURATION --rpc-url "$RPC" | cut -d' ' -f1)   # 7671 at 0.10 USDC a year
cast send 0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48 "approve(address,uint256)" $REG $PRICE --rpc-url "$RPC" --account <wallet>
# ATT = (agentId, agentChainId, claimer, nonce, deadline, signature) from POST <gateway>/claim/attest
cast send $REG "claim(string,uint64,(uint256,uint256,address,uint256,uint64,bytes))" $LABEL $DURATION "$ATT" \
  --rpc-url "$RPC" --account <wallet>
```

Then `UR.resolve(dnsEncode("acme-ops.universe.eth"), addr/text)` through the Universal Resolver should answer from
`EntityResolver`, and `getOwner(labelhash)` / `getExpiry(labelhash)` on the subregistry show the wallet and expiry.

## Tests

`cd contracts && forge test --match-contract UniverseRegistrar -vvv`: 38 tests against the real
`PermissionedRegistry` from ensdomains/contracts-v2@48b3e2d (vendored under `contracts/vendor/`, tests only), with a
mock USDC and a mock ERC-8004 Identity Registry.
