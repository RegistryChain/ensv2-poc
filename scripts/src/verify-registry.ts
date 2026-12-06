/**
 * EID-802 step 3 / EID-803 test A, read-only: the ENSv2 registry and the Universal Resolver V2 both point
 * <POC_LABEL>.eth at RESOLVER_ADDRESS.   RESOLVER_ADDRESS=0x… pnpm --filter @ensv2-poc/scripts verify-registry
 */
import { getAddress, type Address } from "viem";
import { client, dnsEncode, env, ETH_REGISTRY, labelhash, RC_SAFE, registryAbi, ROLE_SET_RESOLVER, UNIVERSAL_RESOLVER, universalResolverAbi } from "./sepolia.js";

export async function checkRegistry(rpc: string, label: string, resolver: Address) {
  const c = client(rpc);
  const onRegistry = await c.readContract({ address: ETH_REGISTRY, abi: registryAbi, functionName: "getResolver", args: [label] });
  const [found, node, offset] = await c.readContract({
    address: UNIVERSAL_RESOLVER,
    abi: universalResolverAbi,
    functionName: "findResolver",
    args: [dnsEncode(`${label}.eth`)],
  });
  const safeHasRole = await c.readContract({
    address: ETH_REGISTRY,
    abi: registryAbi,
    functionName: "hasRoles",
    args: [BigInt(labelhash(label)), ROLE_SET_RESOLVER, RC_SAFE],
  });
  const ok = getAddress(onRegistry) === getAddress(resolver) && getAddress(found) === getAddress(resolver) && offset === 0n;
  return { ok, registryGetResolver: onRegistry, urFindResolver: { resolver: found, node, offset: offset.toString() }, safeHasSetResolverRole: safeHasRole };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const r = await checkRegistry(env("SEPOLIA_RPC", "https://ethereum-sepolia-rpc.publicnode.com"), env("POC_LABEL", "uni"), env("RESOLVER_ADDRESS") as Address);
  console.log(JSON.stringify(r, null, 2));
  process.exit(r.ok ? 0 : 1);
}
