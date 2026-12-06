import { describe, expect, it } from "vitest";
import { decodeAbiParameters, decodeFunctionResult, encodeFunctionData, namehash, toHex, type Hex } from "viem";
import { packetToBytes } from "viem/ens";
import { answer, resolverAbi } from "../src/resolve.js";
import { MemoryEntityStore } from "../src/store.js";

const ROOT_ADDR = "0x6719a70e3B9652d0Cd3D4Cd28A93556497e2bF96";
const store = new MemoryEntityStore([
  { _id: "uniswap.dao.registry.test", name: "Uniswap", addr: { "60": "0x1a9c8182c09f50c8318d769245bea52c32be35bc" } },
  { _id: "acme-ops.ai.registry.test", name: "Acme Ops", addr: { "60": "0x848ce069f1f4f1a8f2a422eb2c849b5de29ef5fe" } },
  { _id: "acme.public.registry.test", name: "Acme" },
]);
const dns = (name: string) => toHex(packetToBytes(name));
const addrCall = (name: string) => encodeFunctionData({ abi: resolverAbi, functionName: "addr", args: [namehash(name)] });
const textCall = (name: string, key: string) =>
  encodeFunctionData({ abi: resolverAbi, functionName: "text", args: [namehash(name), key] });
const resolve = (name: string, inner: Hex) =>
  encodeFunctionData({ abi: resolverAbi, functionName: "resolve", args: [dns(name), inner] });
const asAddr = (r: Hex) => decodeFunctionResult({ abi: resolverAbi, functionName: "addr", args: [namehash("x")], data: r });
const asString = (r: Hex) => decodeAbiParameters([{ type: "string" }], r)[0];

describe("universe.eth: root address, agents as <slug>.universe.eth", () => {
  const U = { label: "universe", rootRecord: "", rootAddr: ROOT_ADDR, nameSuffixes: ["ai.registry.test"] };

  it("universe.eth itself answers POC_ROOT_ADDR, texts empty", async () => {
    expect(asAddr((await answer(resolve("universe.eth", addrCall("universe.eth")), store, U)).result)).toBe(ROOT_ADDR);
    expect(asString((await answer(resolve("universe.eth", textCall("universe.eth", "name")), store, U)).result)).toBe("");
    // bare legacy getter on the root node
    expect(asAddr((await answer(addrCall("universe.eth"), store, U)).result)).toBe(ROOT_ADDR);
  });

  it("<slug>.universe.eth reads the agent <slug>.ai.registry.test; companies are not served", async () => {
    const r = await answer(resolve("acme-ops.universe.eth", textCall("acme-ops.universe.eth", "name")), store, U);
    expect(asString(r.result)).toBe("Acme Ops");
    expect(asString((await answer(resolve("acme.universe.eth", textCall("x", "name")), store, U)).result)).toBe("");
    expect(asString((await answer(resolve("acme-ops.ai.universe.eth", textCall("x", "name")), store, U)).result)).toBe("");
  });

  it("a root record keeps its texts, rootAddr overrides only addr", async () => {
    const M = { ...U, rootRecord: "uniswap.dao.registry.test" };
    expect(asString((await answer(resolve("universe.eth", textCall("universe.eth", "name")), store, M)).result)).toBe("Uniswap");
    expect(asAddr((await answer(resolve("universe.eth", addrCall("universe.eth")), store, M)).result)).toBe(ROOT_ADDR);
  });
});
