import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { text } from "../src/record/codec.js";
import { fixtureDocs } from "./helpers.js";

describe("record codec", () => {
  it("entity.schema.json is the pinned copy", () => {
    const file = readFileSync(new URL("../src/record/entity.schema.json", import.meta.url));
    expect(createHash("sha256").update(file).digest("hex")).toBe(
      "7867fd9406539f590b19fb7fa00648aae46678f3e59183e5f450b012b758b334",
    );
  });

  it("serves public keys and hides private ones", () => {
    const [dao] = fixtureDocs();
    expect(text(dao!, "name")).toBe("Uniswap");
    expect(text(dao!, "dao-role-label[0]")).toBe("UNI holders");
    expect(text(dao!, "id.entity")).toBe("uniswap.dao.registry.test");
    expect(text(dao!, "id.entity.source-record-id")).toBe(""); // private
    expect(text(dao!, "not-a-key")).toBe("");
  });
});
