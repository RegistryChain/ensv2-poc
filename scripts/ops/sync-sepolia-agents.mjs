// EID-802: mirror the Ethereum-mainnet ERC-8004 agents (`_agentKey` eip155:1:*) from the mainnet EntityId.entities
// (kept current by `entity-migrate tail --network mainnet` and the 8004-sync writer) into the Sepolia EntityId.entities
// the ENSv2 gateway reads. Kutaibah, 2026-12-06: for this project the Sepolia `entities` is production.
//
// Rules (both modes): upsert the mainnet document by _id; an agent renamed on mainnet (agent-<id> -> <name>-<id>) has its
// old Sepolia _id deleted; Sepolia-only agents and non-agent records are never touched; an _id held on Sepolia by another
// agent is skipped and counted. Every replaced or deleted document is saved to /backup first.
//
//   MODE=incremental  agents named in mainnet `entity_changes` after the checkpoint (/state/checkpoint.json, an
//                     entity_changes _id; ObjectIds grow with time, so the _id index serves the query)
//   MODE=full         every Ethereum agent (about 57k documents); daily reconcile and first run
// APPLY=true writes; anything else is a dry run. Runs on the 8004-sync droplet in the 8004-sync image (it has the
// mongodb driver), from deploy: scripts/ops/sync-sepolia-agents.sh (S_URI / M_URI come from the droplet's env files).
import { MongoClient, ObjectId } from "mongodb";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const STARTED = Math.floor(Date.now() / 1000);
const MODE = process.env.MODE === "full" ? "full" : "incremental";
const APPLY = process.env.APPLY === "true";
const STATE = "/state/checkpoint.json";
const ETH = /^eip155:1:/;
const AGENT_ID = /\.ai\.entity\.id$/;

const m = new MongoClient(process.env.M_URI, { readPreference: "secondaryPreferred" });
const s = new MongoClient(process.env.S_URI);
await m.connect();
await s.connect();
const mdb = m.db("EntityId");
const mc = mdb.collection("entities");
const sc = s.db("EntityId").collection("entities");

let mainDocs;
let nextCheckpoint = null;
if (MODE === "full") {
  mainDocs = await mc.find({ _agentKey: { $regex: "^eip155:1:" } }).toArray();
} else {
  if (!existsSync(STATE)) throw new Error(`${STATE} missing: run MODE=full first, or write {"after":"<ObjectId>"}`);
  const after = new ObjectId(JSON.parse(readFileSync(STATE, "utf8")).after);
  const changes = await mdb
    .collection("entity_changes")
    .find({ _id: { $gt: after } }, { projection: { _id: 1, entityId: 1 } })
    .sort({ _id: 1 })
    .limit(50_000)
    .toArray();
  nextCheckpoint = changes.length ? changes[changes.length - 1]._id.toHexString() : after.toHexString();
  const ids = [...new Set(changes.map((c) => c.entityId).filter((id) => typeof id === "string" && AGENT_ID.test(id)))];
  mainDocs = ids.length ? await mc.find({ _id: { $in: ids }, _agentKey: { $regex: "^eip155:1:" } }).toArray() : [];
}

const keys = mainDocs.map((d) => d._agentKey);
const sepByKey = new Map((await sc.find({ _agentKey: { $in: keys } }).toArray()).map((d) => [d._agentKey, d]));
const sepHolders = new Map(
  (await sc.find({ _id: { $in: mainDocs.map((d) => d._id) } }, { projection: { _id: 1, _agentKey: 1 } }).toArray()).map(
    (d) => [d._id, d._agentKey],
  ),
);

const st = { mode: MODE, apply: APPLY, mainDocs: mainDocs.length, new: 0, changed: 0, same: 0, renamed: 0, idTakenByOther: 0 };
const ops = [];
const backup = [];
for (const d of mainDocs) {
  if (!ETH.test(d._agentKey ?? "")) continue;
  const old = sepByKey.get(d._agentKey);
  const holder = sepHolders.get(d._id);
  if (holder !== undefined && holder !== d._agentKey) {
    st.idTakenByOther++;
    continue;
  }
  const upsert = { replaceOne: { filter: { _id: d._id }, replacement: d, upsert: true } };
  if (!old) {
    st.new++;
    ops.push(upsert);
  } else if (old._id !== d._id) {
    st.renamed++;
    backup.push(old);
    ops.push({ deleteOne: { filter: { _id: old._id } } }, upsert);
  } else if (JSON.stringify(old) === JSON.stringify(d)) {
    st.same++;
  } else {
    st.changed++;
    backup.push(old);
    ops.push(upsert);
  }
}
st.ops = ops.length;

if (APPLY && ops.length) {
  if (backup.length) {
    const ts = new Date().toISOString().replace(/[:.]/g, "-");
    writeFileSync(`/backup/sepolia-agents-${MODE}-${ts}.json`, JSON.stringify(backup));
  }
  let writes = 0;
  for (let i = 0; i < ops.length; i += 500) {
    const r = await sc.bulkWrite(ops.slice(i, i + 500), { ordered: true });
    writes += r.upsertedCount + r.modifiedCount + r.deletedCount;
  }
  st.writes = writes;
}
if (APPLY) {
  // full: incremental runs pick up from just before this run started; incremental: from the last change read
  const cp = MODE === "full" ? ObjectId.createFromTime(STARTED - 120).toHexString() : nextCheckpoint;
  writeFileSync(STATE, JSON.stringify({ after: cp, at: new Date().toISOString() }));
  st.checkpoint = cp;
}
console.log(JSON.stringify({ at: new Date().toISOString(), ...st }));
await m.close();
await s.close();
