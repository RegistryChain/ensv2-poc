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
