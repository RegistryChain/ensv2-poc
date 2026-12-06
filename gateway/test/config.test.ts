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
