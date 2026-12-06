import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { text } from "../src/record/codec.js";
import { fixtureDocs } from "./helpers.js";

describe("record codec", () => {
  it("entity.schema.json is the pinned copy", () => {
    const file = readFileSync(new URL("../src/record/entity.schema.json", import.meta.url));
    expect(createHash("sha256").update(file).digest("hex")).toBe(
      "62284f5dd0465ebeb599680d1b2a77e493deb6568b89cfb41f5d2e80489efe81",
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
