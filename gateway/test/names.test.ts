import { describe, expect, it } from "vitest";
import { presentName, recordIdsFor } from "../src/names.js";

const MAP = { label: "uni", rootRecord: "uniswap.dao.entity.id", nameSuffixes: ["ai.entity.id", "public.entity.id", "dao.entity.id"] };

describe("recordIdsFor: short names, suffixes in order", () => {
  it("root, subname, other names", () => {
    expect(recordIdsFor("uni.eth", MAP)).toEqual(["uniswap.dao.entity.id"]);
    expect(recordIdsFor("Bot-12.UNI.eth", MAP)).toEqual(["bot-12.ai.entity.id", "bot-12.public.entity.id", "bot-12.dao.entity.id"]);
    expect(recordIdsFor("vitalik.eth", MAP)).toEqual([]);
    expect(recordIdsFor(".uni.eth", MAP)).toEqual([]);
  });
});

describe("presentName (EID-804), the inverse of recordIdsFor", () => {
  it("the root record is presented as <label>.eth", () => {
    expect(presentName("uniswap.dao.entity.id", MAP)).toBe("uni.eth");
  });

  it("<slug>.<any listed suffix> is presented as <slug>.<label>.eth", () => {
    expect(presentName("948-kutaibah.public.entity.id", MAP)).toBe("948-kutaibah.uni.eth");
    expect(presentName("acme-ops.ai.entity.id", MAP)).toBe("acme-ops.uni.eth");
    expect(presentName("compound.dao.entity.id", MAP)).toBe("compound.uni.eth");
    expect(presentName("ACME.Public.Entity.ID", MAP)).toBe("acme.uni.eth");
  });

  it("anything else is unchanged", () => {
    for (const v of ["acme.us-de.entity.id", "public.entity.id", "5493001KJTIIGC8Y1R12", "https://acme.public.entity.id", "see acme.public.entity.id", "", "Uniswap"])
      expect(presentName(v, MAP)).toBe(v);
  });

  it("the presented name looks the record up again", () => {
    for (const id of ["uniswap.dao.entity.id", "948-kutaibah.public.entity.id", "acme-ops.ai.entity.id", "a.b.public.entity.id"])
      expect(recordIdsFor(presentName(id, MAP), MAP)).toContain(id);
  });

  it("renaming the public name is one setting", () => {
    expect(presentName("948-kutaibah.public.entity.id", { ...MAP, label: "acme" })).toBe("948-kutaibah.acme.eth");
  });
});

describe("zones (EID-802): <slug>.ai.universe.eth -> <slug>.ai.entity.id, agents only", () => {
  const U = { label: "universe", rootRecord: "", rootAddr: "0x6719a70e3B9652d0Cd3D4Cd28A93556497e2bF96", nameSuffixes: ["ai:ai.entity.id"] };

  it("only the ai zone is served", () => {
    expect(recordIdsFor("Bot-12.AI.universe.eth", U)).toEqual(["bot-12.ai.entity.id"]);
    expect(recordIdsFor("bot-12.universe.eth", U)).toEqual([]);
    expect(recordIdsFor("acme.public.universe.eth", U)).toEqual([]);
    expect(recordIdsFor("ai.universe.eth", U)).toEqual([]);
    expect(recordIdsFor("universe.eth", U)).toEqual([]);
    expect(recordIdsFor("bot-12.ai.uni.eth", U)).toEqual([]);
  });

  it("agent names are presented under the zone; other suffixes are unchanged", () => {
    expect(presentName("acme-ops.ai.entity.id", U)).toBe("acme-ops.ai.universe.eth");
    expect(presentName("acme.public.entity.id", U)).toBe("acme.public.entity.id");
    expect(presentName("uniswap.dao.entity.id", U)).toBe("uniswap.dao.entity.id");
    expect(recordIdsFor(presentName("acme-ops.ai.entity.id", U), U)).toEqual(["acme-ops.ai.entity.id"]);
  });

  it("zone and zone-less entries can be mixed, in order", () => {
    const M = { ...U, nameSuffixes: ["ai:ai.entity.id", "public.entity.id"] };
    expect(recordIdsFor("x.ai.universe.eth", M)).toEqual(["x.ai.entity.id", "x.ai.public.entity.id"]);
    expect(recordIdsFor("x.universe.eth", M)).toEqual(["x.public.entity.id"]);
  });
});
