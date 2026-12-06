import { readFileSync } from "node:fs";
import { decode } from "../src/record/codec.js";
import type { EntityDocument } from "../src/store.js";

const fixture = (file: string) =>
  JSON.parse(readFileSync(new URL(`./fixtures/${file}`, import.meta.url), "utf8")) as Record<string, string>;

/** Stored documents (EID-163 plan D1) built from RC-MCP example records with the vendored codec. */
export function fixtureDocs(): EntityDocument[] {
  const dao = decode(fixture("14-dao-uniswap.json")) as EntityDocument;
  dao.addr = { "60": "0x1a9c8182c09f50c8318d769245bea52c32be35bc" };
  dao.contenthash = "0xe301017012201b6a5b6b0b2b5e0ef2f0b0c7d8d7a5b8a2e6f3c2b1a0f9e8d7c6b5a4f3e2d1c0b9a8";
  dao._node = "0x0000000000000000000000000000000000000000000000000000000000000000";
  const agent = decode(fixture("03-agent-entity.json")) as EntityDocument;
  agent.addr = { "60": "0x848ce069f1f4f1a8f2a422eb2c849b5de29ef5fe", "2147492101": "0x848ce069f1f4f1a8f2a422eb2c849b5de29ef5fe" };
  // Links to other records by Entity.ID name, under the served suffix, the root record and another suffix (EID-804).
  const linked = decode({
    "id.entity": "linked-ops.ai.entity.id",
    name: "Linked Ops",
    url: "https://linked-ops.ai.entity.id",
    "member-entity-id[0]": "acme-ops.ai.entity.id",
    "member-entity-id[1]": "acme-robotics.public.entity.id",
    "relationship-end-node-id[0]": "uniswap.dao.entity.id",
    "relationship-end-node-id[1]": "acme-robotics.us-de.entity.id",
  }) as EntityDocument;
  // A company under public.entity.id, and one that shares the agent's slug (the agent must win).
  const company = decode({ "id.entity": "acme-robotics.public.entity.id", name: "Acme Robotics" }) as EntityDocument;
  const twin = decode({ "id.entity": "acme-ops.public.entity.id", name: "Acme Ops Company" }) as EntityDocument;
  return [dao, agent, linked, company, twin];
}

export const MAP = { label: "uni", rootRecord: "uniswap.dao.entity.id", nameSuffixes: ["ai.entity.id", "public.entity.id", "dao.entity.id"] };
