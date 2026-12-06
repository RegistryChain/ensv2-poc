import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { recoverAddress, type Address, type Hex } from "viem";
import { makeSignatureHash, signResponse, signerAddress } from "../src/signer.js";
import { answer } from "../src/resolve.js";
import { MemoryEntityStore } from "../src/store.js";
import { MAP } from "./helpers.js";

const v = JSON.parse(readFileSync(new URL("../../test/vectors/sign.json", import.meta.url), "utf8")) as Record<string, string> & {
  expires: number;
};

describe("shared signing vector (test/vectors/sign.json)", () => {
  it("the gateway signer reproduces it byte for byte", async () => {
    expect(signerAddress(v.privateKey as Hex)).toBe(v.signer);
    expect(makeSignatureHash(v.sender as Address, BigInt(v.expires), v.request as Hex, v.result as Hex)).toBe(v.digest);
    const response = await signResponse({
      privateKey: v.privateKey as Hex,
      sender: v.sender as Address,
      request: v.request as Hex,
      result: v.result as Hex,
      expires: BigInt(v.expires),
    });
    expect(response).toBe(v.response);
  });

  it("the signature is over the raw digest (no EIP-191 wrap)", async () => {
    const sig = `0x${v.response.slice(-130 - 62, -62)}` as Hex; // 65-byte sig, ABI-padded to 96 bytes
    expect(sig).toBe(v.signature);
    expect(await recoverAddress({ hash: v.digest as Hex, signature: v.signature as Hex })).toBe(v.signer);
  });

  it("the vector's request is answered with the vector's result", async () => {
    const store = new MemoryEntityStore([{ _id: MAP.rootRecord, name: v.value }]);
    const { name, result } = await answer(v.request as Hex, store, MAP);
    expect(name).toBe(v.name);
    expect(result).toBe(v.result);
  });
});
