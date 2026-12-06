import { describe, expect, it } from "vitest";
import type { NameMap } from "../src/names.js";
import { baseOf, shortHolders, shortNameDoc } from "../src/short.js";
import { MemoryEntityStore } from "../src/store.js";

const map: NameMap = { label: "universe", rootRecord: "", nameSuffixes: ["ai.entity.id"], chainIds: [1] };
const agent = (slug: string, chain: number, id: string) => ({ _id: `${slug}.ai.entity.id`, _agentKey: `eip155:${chain}:${id}` });
const store = new MemoryEntityStore([
  agent("jeff-zyfai-9750", 1, "9750"),
  agent("jeff-zyfai-12000", 1, "12000"),
  agent("jeff-zyfai-5", 8453, "5"), // other chain: not served, cannot hold the name
  agent("taken-7", 1, "7"),
  { _id: "taken.ai.entity.id" }, // a record of its own keeps its slug
  agent("agent-3", 1, "3"),
]);

describe("short agent names", () => {
  it("strips only the agent's own id, never the index fallback `agent`", () => {
    expect(baseOf("jeff-zyfai-9750", "9750")).toBe("jeff-zyfai");
    expect(baseOf("jeff-zyfai-9750", "12")).toBeNull();
    expect(baseOf("agent-3", "3")).toBeNull();
  });

  it("gives the short name to the lowest agentId on a served chain, and not onto an existing record", async () => {
    const holders = await shortHolders(store, ["jeff-zyfai", "taken", "nobody"], map);
    expect(holders.get("jeff-zyfai")).toBe("jeff-zyfai-9750.ai.entity.id");
    expect(holders.has("taken")).toBe(false);
    expect(holders.has("nobody")).toBe(false);
  });

  it("resolves the short name to that record", async () => {
    expect((await shortNameDoc(store, "jeff-zyfai", map))?._id).toBe("jeff-zyfai-9750.ai.entity.id");
    expect(await shortNameDoc(store, "nobody", map)).toBeNull();
  });
});
