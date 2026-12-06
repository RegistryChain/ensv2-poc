import { encodeAbiParameters, encodePacked, keccak256, type Address, type Hex } from "viem";
import { privateKeyToAccount, sign } from "viem/accounts";

/**
 * ENS reference digest (ensdomains/offchain-resolver SignatureVerifier.makeSignatureHash):
 * keccak256(abi.encodePacked(hex"1900", target, uint64 expires, keccak256(request), keccak256(result))).
 * Signed RAW: no EIP-191 personal_sign wrap and no chain id. The V1 gateway signs the same digest with
 * personal_sign; EntityResolver would reject that (EID-799 GATE 2 decision).
 */
export function makeSignatureHash(target: Address, expires: bigint, request: Hex, result: Hex): Hex {
  return keccak256(
    encodePacked(["bytes", "address", "uint64", "bytes32", "bytes32"], ["0x1900", target, expires, keccak256(request), keccak256(result)]),
  );
}

export function signerAddress(privateKey: Hex): Address {
  return privateKeyToAccount(privateKey).address;
}

/** `abi.encode(bytes result, uint64 expires, bytes sig)`, the response `resolveWithProof` decodes. */
export async function signResponse(opts: {
  privateKey: Hex;
  sender: Address;
  request: Hex;
  result: Hex;
  expires: bigint;
}): Promise<Hex> {
  const digest = makeSignatureHash(opts.sender, opts.expires, opts.request, opts.result);
  const sig = await sign({ hash: digest, privateKey: opts.privateKey, to: "hex" });
  return encodeAbiParameters([{ type: "bytes" }, { type: "uint64" }, { type: "bytes" }], [opts.result, opts.expires, sig]);
}
