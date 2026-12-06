import { describe, expect, it } from "vitest";
import { presentName, recordIdFor } from "../src/names.js";

const MAP = { label: "uni", rootRecord: "uniswap.dao.entity.id", nameSuffix: "public.entity.id" };

describe("presentName (EID-804), the inverse of recordIdFor", () => {
  it("the root record is presented as <label>.eth", () => {
    expect(presentName("uniswap.dao.entity.id", MAP)).toBe("uni.eth");
  });

  it("<slug>.<nameSuffix> is presented as <slug>.<label>.eth", () => {
    expect(presentName("948-kutaibah.public.entity.id", MAP)).toBe("948-kutaibah.uni.eth");
    expect(presentName("ACME.Public.Entity.ID", MAP)).toBe("acme.uni.eth");
  });

  it("anything else is unchanged", () => {
    for (const v of ["acme-ops.ai.entity.id", "public.entity.id", "5493001KJTIIGC8Y1R12", "https://acme.public.entity.id", "see acme.public.entity.id", "", "Uniswap"])
      expect(presentName(v, MAP)).toBe(v);
  });

  it("round-trips through recordIdFor", () => {
    for (const id of ["uniswap.dao.entity.id", "948-kutaibah.public.entity.id", "a.b.public.entity.id"])
      expect(recordIdFor(presentName(id, MAP), MAP)).toBe(id);
  });

  it("renaming the public name is one setting", () => {
    expect(presentName("948-kutaibah.public.entity.id", { ...MAP, label: "acme" })).toBe("948-kutaibah.acme.eth");
  });
});
