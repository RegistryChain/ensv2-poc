import { serve } from "@hono/node-server";
import { makeApp } from "./app.js";
import { loadConfig } from "./config.js";
import { signerAddress } from "./signer.js";
import { MongoEntityStore } from "./store.js";

const config = loadConfig();
const store = MongoEntityStore.connect(config.storeUrl, config.storeDb, config.storeCollection);
const app = makeApp({
  store,
  map: { label: config.label, rootRecord: config.rootRecord, rootAddr: config.rootAddr, nameSuffixes: config.nameSuffixes, chainIds: config.chainIds },
  privateKey: config.privateKey,
  ttlSeconds: config.ttlSeconds,
  claim: config.claim,
});

const server = serve({ fetch: app.fetch, port: config.port }, (info) => {
  // Only public values: the signer address, never the key or the store URL.
  console.log(JSON.stringify({ msg: "listening", port: info.port, signer: signerAddress(config.privateKey), claimSigner: config.claim ? signerAddress(config.claim.privateKey) : null, name: `${config.label}.eth` }));
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.close();
    void store.close().finally(() => process.exit(0));
  });
}
