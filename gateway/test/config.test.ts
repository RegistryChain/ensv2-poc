import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

const ENV = {
  GATEWAY_V2_PRIVATE_KEY: `0x${"11".repeat(32)}`,
  ENTITY_STORE_URL: "mongodb://localhost/test",
  ENTITY_STORE_DB: "agents",
  ENTITY_NAME_SUFFIXES: "ai.registry.test",
  POC_LABEL: "uni",
  POC_ROOT_RECORD: "uniswap.dao.registry.test",
};

describe("loadConfig name suffixes", () => {
  it("store database and name suffixes come from the environment, never from the repo", () => {
    expect(loadConfig(ENV).nameSuffixes).toEqual(["ai.registry.test"]);
    expect(loadConfig(ENV).storeDb).toBe("agents");
    const { ENTITY_NAME_SUFFIXES: _s, ...noSuffixes } = ENV;
    expect(() => loadConfig(noSuffixes)).toThrow(/ENTITY_NAME_SUFFIXES/);
    const { ENTITY_STORE_DB: _d, ...noDb } = ENV;
    expect(() => loadConfig(noDb)).toThrow(/ENTITY_STORE_DB/);
  });

  it("ENTITY_NAME_SUFFIXES is an ordered comma list", () => {
    expect(loadConfig({ ...ENV, ENTITY_NAME_SUFFIXES: " AI.registry.test, public.registry.test ,," }).nameSuffixes).toEqual(["ai.registry.test", "public.registry.test"]);
  });
});

describe("loadConfig NAME_ALIASES", () => {
  it("is an optional comma list of DNS names, lower case", () => {
    expect(loadConfig(ENV).aliases).toEqual([]);
    expect(loadConfig({ ...ENV, NAME_ALIASES: " OpenAgent.ing, x.example ,," }).aliases).toEqual(["openagent.ing", "x.example"]);
    expect(() => loadConfig({ ...ENV, NAME_ALIASES: "https://openagent.ing" })).toThrow(/NAME_ALIASES/);
  });
});

describe("loadConfig root of <label>.eth", () => {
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

});
