import { Hono } from "hono";
import { cors } from "hono/cors";
import { isAddress, isHex, type Address, type Hex } from "viem";
import { answer, BadRequest } from "./resolve.js";
import { signResponse, signerAddress } from "./signer.js";
import type { NameMap } from "./names.js";
import type { EntityStore } from "./store.js";

export interface AppDeps {
  store: EntityStore;
  map: NameMap;
  privateKey: Hex;
  ttlSeconds: number;
  /** Seconds since epoch; injectable for tests. */
  now?: () => number;
  log?: (line: Record<string, unknown>) => void;
}

/**
 * EIP-3668 gateway. URL template in the resolver: `<base>/{sender}/{data}.json` (GET); clients may also
 * POST `{ sender, data }` to `<base>/`. Both answer `{ "data": abi.encode(result, expires, sig) }`.
 */
export function makeApp(deps: AppDeps) {
  const now = deps.now ?? (() => Math.floor(Date.now() / 1000));
  const log = deps.log ?? ((line) => console.log(JSON.stringify(line)));
  const signer = signerAddress(deps.privateKey);
  const app = new Hono();

  app.use("*", cors({ origin: "*", allowMethods: ["GET", "POST", "OPTIONS"], allowHeaders: ["Content-Type"] }));

  app.get("/health", (c) => c.json({ ok: true, signer, name: `${deps.map.label}.eth` }));

  async function handle(sender: string, data: string) {
    if (!isAddress(sender, { strict: false })) throw new BadRequest("sender is not an address");
    if (!isHex(data) || data.length < 10) throw new BadRequest("data is not hex calldata");
    const request = data.toLowerCase() as Hex;
    const { name, result } = await answer(request, deps.store, deps.map);
    const expires = BigInt(now() + deps.ttlSeconds);
    const signed = await signResponse({ privateKey: deps.privateKey, sender: sender as Address, request, result, expires });
    log({ msg: "answer", sender, selector: request.slice(0, 10), name });
    return signed;
  }

  function fail(c: { json: (b: unknown, s: 400 | 500) => Response }, e: unknown) {
    if (e instanceof BadRequest) return c.json({ message: e.message }, 400);
    log({ msg: "error", error: (e as Error).message });
    return c.json({ message: "internal error" }, 500);
  }

  app.get("/:sender/:file", async (c) => {
    const data = c.req.param("file").replace(/\.json$/, "");
    try {
      return c.json({ data: await handle(c.req.param("sender"), data) });
    } catch (e) {
      return fail(c, e);
    }
  });

  app.post("/", async (c) => {
    let body: { sender?: unknown; data?: unknown };
    try {
      body = await c.req.json();
    } catch {
      return c.json({ message: "body must be JSON { sender, data }" }, 400);
    }
    try {
      return c.json({ data: await handle(String(body.sender ?? ""), String(body.data ?? "")) });
    } catch (e) {
      return fail(c, e);
    }
  });

  return app;
}
