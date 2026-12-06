import { createRequire } from "node:module";

type Sdk = typeof import("@zkpassport/sdk");

let sdk: Sdk | undefined;

/**
 * `@zkpassport/sdk`, loaded on first use: the prover libraries are heavy and name resolution never needs them.
 * Its CommonJS build, because the ESM build imports `buffer/` as a directory, which Node's ESM loader refuses
 * (0.22.1).
 */
export function loadZkPassportSdk(): Sdk {
  return (sdk ??= createRequire(import.meta.url)("@zkpassport/sdk") as Sdk);
}
