# ENSv2 PoC: investigation (Phases 1–2, EID-799)

Summary of the GATE 1 and GATE 2 findings on EID-799 (2026-12-05/06). The full text, with sources, is in those comments.

## V1 (today)

- V1 DatabaseResolver (Sepolia `0xa9a644ebe584ce3daf3d147d42a73e838fd3d1af`) reverts `OffchainLookup(resolver, ["https://shark-app-gb9i7.ondigitalocean.app/{sender}/{data}.json"], <inner call>, 0xf4d4d2f8 resolveWithProof, abi.encode(callData, resolver))`.
- The V1 gateway (`registrychain-gateway`, `src/middlewares/signer.ts`) signs `keccak256(0x1900 ‖ sender ‖ uint64 expires ‖ keccak256(callData) ‖ keccak256(result))` with **EIP-191 personal_sign**. Response: `abi.encode(bytes result, uint64 expires, bytes sig)`. The TTL is 100 days.
- Records come from `entityresolverrecords` (one document per name). UR V2 already resolves `*.entity.id` through the V1 stack: UR → DNSTLDResolver → V1 registry → DatabaseResolver → V1 gateway. Checked by `scripts/src/v1-check.ts`.

## ENSv2 on Sepolia

- Readiness: "Everything below can be tested against the ENSv2 deployment on Sepolia today" (docs.ens.domains/web/ensv2-readiness).
- Root registry `0xb458d6a3a77919449d03e7a6903c26827c1ec43f`; `.eth` registry (ETHRegistry, PermissionedRegistry) `0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4`; UR V2 `0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe` (`isENSv2()` = true). Source: docs.ens.domains/learn/deployments plus on-chain checks.
- Resolver assignment: `ETHRegistry.setResolver(uint256 anyId, address)` needs `ROLE_SET_RESOLVER = 1<<24` on the name. Roles are granted with `grantRoles(anyId, bitmap, account)` (`PermissionedRegistry.sol`, contracts-v2 `48b3e2d`).
- UR V2 and resolvers: `findResolver` walks the registries and the deepest `getResolver` wins. When `supportsInterface(0x9061b923)` is true, every call is wrapped as `resolve(dnsName, call)`. Without ERC-7996 `RESOLVE_MULTICALL`, batches are split one per record through the batch gateway (ENSIP-21).
- Test name: `uni.eth`, owned by Kutaibah's `0x848c…F5fE`. See `05-deployment-log.md`.

## Decisions (GATE 2)

- New V2 gateway, read-only, on the schema 1.1 store `EntityId.entities` (separate from `entityresolverrecords`). Hosted on DigitalOcean.
- ENS reference signature scheme: raw digest, no EIP-191, no chain id. This deviates from V1 on purpose.
- The RC Safe owns EntityResolver. Assignment option B: `0x848c…` grants `ROLE_SET_RESOLVER` to the Safe, and the Safe calls `setResolver`.
