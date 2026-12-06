import { describe, expect, it } from "vitest";
import { presentName, recordIdsFor } from "../src/names.js";

const MAP = { label: "uni", rootRecord: "uniswap.dao.registry.test", nameSuffixes: ["ai.registry.test", "public.registry.test", "dao.registry.test"] };

describe("recordIdsFor: short names, suffixes in order", () => {
  it("root, subname, other names", () => {
    expect(recordIdsFor("uni.eth", MAP)).toEqual(["uniswap.dao.registry.test"]);
    expect(recordIdsFor("Bot-12.UNI.eth", MAP)).toEqual(["bot-12.ai.registry.test", "bot-12.public.registry.test", "bot-12.dao.registry.test"]);
    expect(recordIdsFor("vitalik.eth", MAP)).toEqual([]);
    expect(recordIdsFor(".uni.eth", MAP)).toEqual([]);
  });
});

describe("presentName, the inverse of recordIdsFor", () => {
  it("the root record is presented as <label>.eth", () => {
    expect(presentName("uniswap.dao.registry.test", MAP)).toBe("uni.eth");
  });

  it("<slug>.<any listed suffix> is presented as <slug>.<label>.eth", () => {
    expect(presentName("948-venture.public.registry.test", MAP)).toBe("948-venture.uni.eth");
    expect(presentName("acme-ops.ai.registry.test", MAP)).toBe("acme-ops.uni.eth");
    expect(presentName("compound.dao.registry.test", MAP)).toBe("compound.uni.eth");
    expect(presentName("ACME.Public.Registry.TEST", MAP)).toBe("acme.uni.eth");
  });

  it("anything else is unchanged", () => {
    for (const v of ["acme.us-de.registry.test", "public.registry.test", "5493001KJTIIGC8Y1R12", "https://acme.public.registry.test", "see acme.public.registry.test", "", "Uniswap"])
      expect(presentName(v, MAP)).toBe(v);
  });

  it("the presented name looks the record up again", () => {
    for (const id of ["uniswap.dao.registry.test", "948-venture.public.registry.test", "acme-ops.ai.registry.test", "a.b.public.registry.test"])
      expect(recordIdsFor(presentName(id, MAP), MAP)).toContain(id);
  });

  it("renaming the public name is one setting", () => {
    expect(presentName("948-venture.public.registry.test", { ...MAP, label: "acme" })).toBe("948-venture.acme.eth");
  });
});
