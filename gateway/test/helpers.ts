import { readFileSync } from "node:fs";
import { decode } from "../src/record/codec.js";
import type { EntityDocument } from "../src/store.js";

const fixture = (file: string) =>
  JSON.parse(readFileSync(new URL(`./fixtures/${file}`, import.meta.url), "utf8")) as Record<string, string>;

/** Stored documents built from example records with the record codec. */
export function fixtureDocs(): EntityDocument[] {
  const dao = decode(fixture("14-dao-uniswap.json")) as EntityDocument;
  dao.addr = { "60": "0x1a9c8182c09f50c8318d769245bea52c32be35bc" };
  dao.contenthash = "0xe301017012201b6a5b6b0b2b5e0ef2f0b0c7d8d7a5b8a2e6f3c2b1a0f9e8d7c6b5a4f3e2d1c0b9a8";
  dao._node = "0x0000000000000000000000000000000000000000000000000000000000000000";
  const agent = decode(fixture("03-agent-entity.json")) as EntityDocument;
  agent.addr = { "60": "0x848ce069f1f4f1a8f2a422eb2c849b5de29ef5fe", "2147492101": "0x848ce069f1f4f1a8f2a422eb2c849b5de29ef5fe" };
  agent._agentKey = "eip155:1:167"; // agent-id[1] on mainnet, so /agents serves it
  // Links to other records by record name, under the served suffix, the root record and another suffix.
  const linked = decode({
    "id.entity": "linked-ops.ai.registry.test",
    name: "Linked Ops",
    url: "https://linked-ops.ai.registry.test",
    "member-entity-id[0]": "acme-ops.ai.registry.test",
    "member-entity-id[1]": "acme-robotics.public.registry.test",
    "relationship-end-node-id[0]": "uniswap.dao.registry.test",
    "relationship-end-node-id[1]": "acme-robotics.us-de.registry.test",
  }) as EntityDocument;
  // A company under public.registry.test, and one that shares the agent's slug (the agent must win).
  const company = decode({ "id.entity": "acme-robotics.public.registry.test", name: "Acme Robotics" }) as EntityDocument;
  const twin = decode({ "id.entity": "acme-ops.public.registry.test", name: "Acme Ops Company" }) as EntityDocument;
  return [dao, agent, linked, company, twin];
}

export const MAP = { label: "uni", rootRecord: "uniswap.dao.registry.test", nameSuffixes: ["ai.registry.test", "public.registry.test", "dao.registry.test"] };
