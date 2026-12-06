import { createHash } from "node:crypto";
import { isAddress } from "viem";
import type { ProofResult, QueryResult } from "@zkpassport/sdk";
import type { ReputationStore, ZkPassportStatus } from "./reputation.js";
import { loadZkPassportSdk } from "./zkpassport-sdk.js";

/**
 * zkPassport settings; the site's button uses the same ones (it reads them from `GET /kyc/zkpassport`).
 * `devMode` accepts mock passports: on for the hackathon only.
 */
export interface ZkPassportSettings {
  /** The site's main domain; zkPassport binds proofs to the domain the button ran on. */
  domain: string;
  /** Every site domain whose proofs are accepted (`domain` first); unset = `domain` only. */
  domains?: readonly string[];
  scope: string;
  devMode: boolean;
}

export class KycRefused extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403,
  ) {
    super(message);
  }
}

/**
 * `POST /kyc/zkpassport` `{ wallet, proofs, queryResult }`: verify a zkPassport proof server-side and record that
 * `wallet` passed. The query discloses nothing: it only binds the wallet (`user_address`) and asks for the
 * non-salted unique identifier, so no personal data reaches the gateway, and only its hash is kept.
 */
export async function verifyZkPassport(
  body: unknown,
  deps: { settings: ZkPassportSettings; store: ReputationStore; now: number },
): Promise<{ wallet: string; status: ZkPassportStatus }> {
  const { wallet, proofs, queryResult, domain: asked } = (body ?? {}) as Record<string, unknown>;
  if (typeof wallet !== "string" || !isAddress(wallet, { strict: false })) throw new KycRefused("wallet is not an address", 400);
  if (!Array.isArray(proofs) || proofs.length === 0) throw new KycRefused("proofs must be a non-empty list", 400);
  if (!queryResult || typeof queryResult !== "object") throw new KycRefused("queryResult is missing", 400);
  const bound = (queryResult as QueryResult).bind?.user_address;
  if (typeof bound !== "string" || bound.toLowerCase() !== wallet.toLowerCase()) {
    throw new KycRefused("the proof is not bound to this wallet", 403);
  }
  const { settings } = deps;
  // The proof is bound to the domain the button ran on: any of the site's domains, the main one by default.
  const domain = asked === undefined || asked === null || asked === "" ? settings.domain : String(asked).toLowerCase();
  if (!(settings.domains ?? [settings.domain]).includes(domain)) throw new KycRefused(`${domain} is not a universe.eth site domain`, 400);
  const { ZKPassport, NullifierType } = loadZkPassportSdk();
  // The query is rebuilt here, never taken from the client: bind the wallet, nothing disclosed.
  const zkpassport = new ZKPassport(domain);
  const { query: originalQuery } = zkpassport
    .createQuery()
    .bind("user_address", bound as `0x${string}`)
    .done();
  const result = await zkpassport.verify({
    proofs: proofs as ProofResult[],
    originalQuery,
    queryResult: queryResult as QueryResult,
    scope: settings.scope,
    devMode: settings.devMode,
    uniqueIdentifierType: NullifierType.NON_SALTED,
  });
  if (!result.verified) throw new KycRefused("the zkPassport proof did not verify", 403);
  if (!result.uniqueIdentifier) throw new KycRefused("the zkPassport proof carries no unique identifier", 403);
  const status: ZkPassportStatus = {
    verified: true,
    verifiedAt: new Date(deps.now * 1000).toISOString().slice(0, 10),
    idHash: `0x${createHash("sha256").update(result.uniqueIdentifier).digest("hex")}`,
  };
  await deps.store.setZkPassport(wallet, status);
  return { wallet: wallet.toLowerCase(), status };
}
