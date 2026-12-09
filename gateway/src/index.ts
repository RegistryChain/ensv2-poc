import { serve } from "@hono/node-server";
import { makeApp } from "./app.js";
import { loadConfig } from "./config.js";
import { MongoReputationStore } from "./reputation.js";
import { loadReserved } from "./reserved.js";
import { signerAddress } from "./signer.js";
import { MongoEntityStore } from "./store.js";

const config = loadConfig();
const store = MongoEntityStore.connect(config.storeUrl, config.storeDb, config.storeCollection);
const reputation = MongoReputationStore.connect(config.reputation.url, config.storeDb, config.reputation.collection);
const app = makeApp({
  store,
  map: { label: config.label, rootRecord: config.rootRecord, rootAddr: config.rootAddr, nameSuffixes: config.nameSuffixes, chainIds: config.chainIds, aliases: config.aliases },
  privateKey: config.privateKey,
  ttlSeconds: config.ttlSeconds,
  claim: config.claim,
  reserved: loadReserved(),
  reputation,
  zkpassport: config.zkpassport,
  gitcoin: config.gitcoin,
  reputationMaxAgeDays: config.reputation.maxAgeDays,
});

const server = serve({ fetch: app.fetch, port: config.port }, (info) => {
  // Only public values: the signer address, never the key or the store URL.
  console.log(JSON.stringify({ msg: "listening", port: info.port, signer: signerAddress(config.privateKey), claimSigner: config.claim ? signerAddress(config.claim.privateKey) : null, zkpassport: config.zkpassport ?? null, gitcoin: config.gitcoin ? { scorerId: config.gitcoin.scorerId } : null, name: `${config.label}.eth` }));
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.close();
    void Promise.allSettled([store.close(), reputation.close()]).finally(() => process.exit(0));
  });
}
