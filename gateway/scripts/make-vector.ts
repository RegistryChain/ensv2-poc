// Regenerates ../test/vectors/sign.json with the gateway's own signer: `pnpm --filter @ensv2-poc/gateway vector`.
import { encodeAbiParameters, encodeFunctionData, namehash, toHex, type Hex } from "viem";
import { packetToBytes } from "viem/ens";
import { resolverAbi } from "../src/resolve.js";
import { makeSignatureHash, signResponse, signerAddress } from "../src/signer.js";

// Test-only key (Foundry/Anvil default account #1). Never used on any real network role.
const privateKey = "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d" as Hex;
const sender = "0x1111111111111111111111111111111111111111";
const name = "uni.eth";
const inner = encodeFunctionData({ abi: resolverAbi, functionName: "text", args: [namehash(name), "name"] });
const request = encodeFunctionData({ abi: resolverAbi, functionName: "resolve", args: [toHex(packetToBytes(name)), inner] });
const result = encodeAbiParameters([{ type: "string" }], ["Uniswap"]);
const expires = 1893456000n; // 2030-01-01T00:00:00Z
const response = await signResponse({ privateKey, sender, request, result, expires });
const [, , signature] = (await import("viem")).decodeAbiParameters(
  [{ type: "bytes" }, { type: "uint64" }, { type: "bytes" }],
  response,
);
console.log(
  JSON.stringify(
    {
      description:
        'Shared contract <-> gateway signing vector (EID-799). digest = keccak256(abi.encodePacked(hex"1900", sender, uint64 expires, keccak256(request), keccak256(result))); signature over the raw digest, no EIP-191 wrap. Test-only key.',
      privateKey,
      signer: signerAddress(privateKey),
      sender,
      name,
      key: "name",
      value: "Uniswap",
      request,
      result,
      expires: Number(expires),
      digest: makeSignatureHash(sender, expires, request, result),
      signature,
      response,
      extraData: encodeAbiParameters([{ type: "bytes" }, { type: "address" }], [request, sender]),
    },
    null,
    2,
  ),
);
