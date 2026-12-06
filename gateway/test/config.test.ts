import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

const ENV = {
  GATEWAY_V2_PRIVATE_KEY: `0x${"11".repeat(32)}`,
  ENTITY_STORE_URL: "mongodb://localhost/test",
  POC_LABEL: "uni",
  POC_ROOT_RECORD: "uniswap.dao.entity.id",
};

describe("loadConfig name suffixes", () => {
  it("defaults to agents only: <slug>.uni.eth -> <slug>.ai.entity.id", () => {
    expect(loadConfig(ENV).nameSuffixes).toEqual(["ai.entity.id"]);
    expect(loadConfig({ ...ENV, ENTITY_NAME_SUFFIX: "public.entity.id" }).nameSuffixes).toEqual(["ai.entity.id"]);
  });

  it("ENTITY_NAME_SUFFIXES is an ordered comma list", () => {
    expect(loadConfig({ ...ENV, ENTITY_NAME_SUFFIXES: " AI.entity.id, public.entity.id ,," }).nameSuffixes).toEqual(["ai.entity.id", "public.entity.id"]);
  });
});

describe("loadConfig root of <label>.eth (EID-802, universe.eth)", () => {
  const { POC_ROOT_RECORD: _, ...NO_ROOT } = ENV;

  it("POC_ROOT_ADDR alone is enough; POC_ROOT_RECORD becomes optional", () => {
    const c = loadConfig({ ...NO_ROOT, POC_ROOT_ADDR: "0x6719a70e3B9652d0Cd3D4Cd28A93556497e2bF96" });
    expect(c.rootRecord).toBe("");
    expect(c.rootAddr).toBe("0x6719a70e3B9652d0Cd3D4Cd28A93556497e2bF96");
  });

  it("one of the two is required, and the address must be one", () => {
    expect(() => loadConfig(NO_ROOT)).toThrow(/POC_ROOT_RECORD or POC_ROOT_ADDR/);
    expect(() => loadConfig({ ...NO_ROOT, POC_ROOT_ADDR: "0x1234" })).toThrow(/POC_ROOT_ADDR/);
  });

  it("zone entries keep their form", () => {
    expect(loadConfig({ ...ENV, ENTITY_NAME_SUFFIXES: "AI:ai.entity.id" }).nameSuffixes).toEqual(["ai:ai.entity.id"]);
  });
});
