// EID-802 (2026-12-06): mirror the Ethereum-mainnet ERC-8004 agents (`_agentKey` eip155:1:*) from the mainnet
// EntityId.entities (kept current by `entity-migrate tail --network mainnet`) into the Sepolia EntityId.entities the
// ENSv2 gateway reads. Upsert by _id; an agent renamed on mainnet (agent-<id> -> <name>-<id>) has its old Sepolia _id
// deleted. Sepolia-only agents and non-agent records are not touched. APPLY=true writes, after saving every replaced or
// deleted document to /backup. Runs on the 8004-sync droplet in the 8004-sync image (it has the mongodb driver):
//   S_URI=<entity-migrate.env target URI> M_URI=<entity-migrate-mainnet.env target URI> docker run --rm --memory=3g \
//     -e NODE_OPTIONS=--max-old-space-size=2600 -e S_URI -e M_URI -e APPLY=false \
//     -v $PWD/sync-sepolia-agents.mjs:/app/s.mjs -v /opt/8004/backups/eid-802:/backup \
//     --entrypoint node registrychain/8004-sync:255fac3 s.mjs
import { MongoClient } from "mongodb";
import { writeFileSync } from "node:fs";
const APPLY = process.env.APPLY === "true";
const F = { _agentKey: { $regex: "^eip155:1:" } };
const m = new MongoClient(process.env.M_URI, { readPreference: "secondaryPreferred" }); await m.connect();
const s = new MongoClient(process.env.S_URI); await s.connect();
const mc = m.db("EntityId").collection("entities"), sc = s.db("EntityId").collection("entities");
const mainDocs = await mc.find(F).toArray();
const sepDocs = await sc.find(F).toArray();
const sepByKey = new Map(sepDocs.map(d => [d._agentKey, d]));
const sepById = new Map((await sc.find({}, { projection: { _id: 1, _agentKey: 1 } }).toArray()).map(d => [d._id, d._agentKey]));
const mainKeys = new Set(mainDocs.map(d => d._agentKey));
const st = { mainAgents: mainDocs.length, sepAgents: sepDocs.length, new: 0, changed: 0, same: 0, renamed: 0, idTakenByOther: 0, sepOnly: 0, sepWithClaim: 0, sepClaimChanged: 0 };
const ops = [], backup = [];
for (const d of mainDocs) {
  const old = sepByKey.get(d._agentKey);
  if (old && old._claim) st.sepWithClaim++;
  if (!old) {
    const holder = sepById.get(d._id);
    if (holder !== undefined && holder !== d._agentKey) { st.idTakenByOther++; continue; }
    st.new++; ops.push({ replaceOne: { filter: { _id: d._id }, replacement: d, upsert: true } }); continue;
  }
  if (old._id !== d._id) { st.renamed++; backup.push(old); ops.push({ deleteOne: { filter: { _id: old._id } } }, { replaceOne: { filter: { _id: d._id }, replacement: d, upsert: true } }); continue; }
  if (JSON.stringify(old) === JSON.stringify(d)) { st.same++; continue; }
  if (old._claim) st.sepClaimChanged++;
  st.changed++; backup.push(old); ops.push({ replaceOne: { filter: { _id: d._id }, replacement: d, upsert: true } });
}
for (const d of sepDocs) if (!mainKeys.has(d._agentKey)) st.sepOnly++;
st.ops = ops.length;
console.log(JSON.stringify(st));
if (APPLY) {
  const ts = new Date().toISOString().replace(/[:.]/g, "-");
  writeFileSync(`/backup/sepolia-entities-agents-before-${ts}.json`, JSON.stringify(backup));
  let done = 0; for (let i = 0; i < ops.length; i += 1000) { const r = await sc.bulkWrite(ops.slice(i, i + 1000), { ordered: true }); done += r.upsertedCount + r.modifiedCount + r.deletedCount; }
  console.log(JSON.stringify({ applied: true, writes: done, backupDocs: backup.length, backupFile: `sepolia-entities-agents-before-${ts}.json`, sepAgentsAfter: await sc.countDocuments(F) }));
}
await m.close(); await s.close();
