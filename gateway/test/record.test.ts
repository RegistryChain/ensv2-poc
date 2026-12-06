import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { text } from "../src/record/codec.js";
import { fixtureDocs } from "./helpers.js";

describe("vendored record codec", () => {
  it("entity.schema.json is the RC-MCP copy (main f0c0cba)", () => {
    const file = readFileSync(new URL("../src/record/entity.schema.json", import.meta.url));
    expect(createHash("sha256").update(file).digest("hex")).toBe(
      "a6a5de73c99efce22e79ca642e8f25850511c5da718f4e7e8cb4f57cdd81dea9",
    );
  });

  it("serves public keys and hides private ones", () => {
    const [dao] = fixtureDocs();
    expect(text(dao!, "name")).toBe("Uniswap");
    expect(text(dao!, "dao-role-label[0]")).toBe("UNI holders");
    expect(text(dao!, "id.entity")).toBe("uniswap.dao.entity.id");
    expect(text(dao!, "id.entity.source-record-id")).toBe(""); // private
    expect(text(dao!, "not-a-key")).toBe("");
  });
});
