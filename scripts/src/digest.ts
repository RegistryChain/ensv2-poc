import { encodePacked, keccak256, type Address, type Hex } from "viem";

/** Same digest as EntityResolver / SignatureVerifier.makeSignatureHash (raw, no EIP-191, no chain id). */
export const makeSignatureHash = (target: Address, expires: bigint, request: Hex, result: Hex): Hex =>
  keccak256(encodePacked(["bytes", "address", "uint64", "bytes32", "bytes32"], ["0x1900", target, expires, keccak256(request), keccak256(result)]));
