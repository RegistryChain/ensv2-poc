import { createPublicClient, http, keccak256, parseAbi, toBytes, toHex, type Address, type Hex } from "viem";
import { packetToBytes } from "viem/ens";
import { sepolia } from "viem/chains";

/**
 * ENSv2 on Sepolia, verified on chain 2026-12-06 (EID-799 GATE 2 and EID-802), source
 * docs.ens.domains/learn/deployments and ensdomains/contracts-v2@48b3e2d.
 */
export const CHAIN_ID = 11155111;
export const ETH_REGISTRY: Address = "0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4";
export const UNIVERSAL_RESOLVER: Address = "0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe";
/** RC Safe (Safe 1.4.1, threshold 1): owns EntityResolver and sends setResolver (option B). */
export const RC_SAFE: Address = "0x834163C217FF4dAeE028f27cEEb6a7fAB51B02b7";
/** Owner of uni.eth (EIP-7702 delegated EOA), holds ROLE_SET_RESOLVER and its admin role on `uni`. */
export const NAME_OWNER: Address = "0x848cE069f1f4F1A8f2A422eb2c849B5DE29Ef5fE";
/** Resolver of uni.eth before the PoC: the rollback target. */
export const PREVIOUS_RESOLVER: Address = "0x1cFD5DB82D10B7aF307D04F45543D8F60503b57c";
/** RegistryRolesLib.ROLE_SET_RESOLVER. */
export const ROLE_SET_RESOLVER = 1n << 24n;

export const registryAbi = parseAbi([
  "function getResolver(string label) view returns (address)",
  "function getOwner(uint256 anyId) view returns (address)",
  "function getExpiry(uint256 anyId) view returns (uint64)",
  "function hasRoles(uint256 resource, uint256 roleBitmap, address account) view returns (bool)",
  "function getResource(uint256 anyId) view returns (uint256)",
  "function grantRoles(uint256 anyId, uint256 roleBitmap, address account) returns (bool)",
  "function setResolver(uint256 anyId, address resolver)",
  "event ResolverUpdated(uint256 indexed tokenId, address indexed resolver, address indexed sender)",
]);

export const universalResolverAbi = parseAbi([
  "function findResolver(bytes name) view returns (address resolver, bytes32 node, uint256 offset)",
  "function resolve(bytes name, bytes data) view returns (bytes result, address resolver)",
  "error ResolverError(bytes errorData)",
  "error UnsupportedResolverProfile(bytes4 selector)",
  "error ResolverNotFound(bytes name)",
]);

export const entityResolverAbi = parseAbi([
  "function resolve(bytes name, bytes data) view returns (bytes)",
  "function resolveWithProof(bytes response, bytes extraData) view returns (bytes)",
  "function supportsInterface(bytes4 interfaceId) view returns (bool)",
  "function signers(address) view returns (bool)",
  "function urls() view returns (string[])",
  "function owner() view returns (address)",
  "error OffchainLookup(address sender, string[] urls, bytes callData, bytes4 callbackFunction, bytes extraData)",
  "error InvalidSigner(address signer)",
  "error WrongSender(address sender)",
]);

export const profileAbi = parseAbi([
  "function addr(bytes32 node) view returns (address)",
  "function addr(bytes32 node, uint256 coinType) view returns (bytes)",
  "function text(bytes32 node, string key) view returns (string)",
  "function contenthash(bytes32 node) view returns (bytes)",
]);

export const labelhash = (label: string): Hex => keccak256(toBytes(label));
export const dnsEncode = (name: string): Hex => toHex(packetToBytes(name));

export function env(name: string, fallback?: string): string {
  const v = process.env[name]?.trim() || fallback;
  if (!v) throw new Error(`${name} is not set`);
  return v;
}

export const rpcUrl = () => env("SEPOLIA_RPC", "https://ethereum-sepolia-rpc.publicnode.com");
/** CCIP-Read on by default; `ccip: false` returns the raw OffchainLookup revert instead of following it. */
export const client = (url = rpcUrl(), { ccip = true } = {}) =>
  createPublicClient({ chain: sepolia, transport: http(url), ...(ccip ? {} : { ccipRead: false as const }) });
