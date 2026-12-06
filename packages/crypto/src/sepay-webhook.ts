import { createHmac, timingSafeEqual } from "node:crypto";

export type SepaySignatureResult =
  | { ok: true }
  | {
      ok: false;
      reason:
        | "MISSING_SECRET"
        | "MISSING_HEADER"
        | "TIMESTAMP_OUT_OF_RANGE"
        | "INVALID_SIGNATURE";
    };

/** SePay signs Unix seconds + "." + original request bytes; never reserialize JSON before verification. */
export function verifySepayWebhookSignature(input: {
  rawBody: string | Uint8Array;
  timestamp: string | null | undefined;
  signature: string | null | undefined;
  secret: string;
  nowSeconds?: number;
}): SepaySignatureResult {
  if (!input.secret) return { ok: false, reason: "MISSING_SECRET" };
  if (!input.timestamp || !input.signature)
    return { ok: false, reason: "MISSING_HEADER" };
  if (!/^[1-9][0-9]{0,11}$/.test(input.timestamp))
    return { ok: false, reason: "TIMESTAMP_OUT_OF_RANGE" };
  const timestamp = Number(input.timestamp);
  const now = input.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (!Number.isSafeInteger(now) || Math.abs(now - timestamp) > 300)
    return { ok: false, reason: "TIMESTAMP_OUT_OF_RANGE" };
  if (!/^sha256=[0-9a-fA-F]{64}$/.test(input.signature))
    return { ok: false, reason: "INVALID_SIGNATURE" };
  const expected = createHmac("sha256", input.secret)
    .update(input.timestamp + ".")
    .update(input.rawBody)
    .digest();
  const received = Buffer.from(input.signature.slice(7), "hex");
  return timingSafeEqual(expected, received)
    ? { ok: true }
    : { ok: false, reason: "INVALID_SIGNATURE" };
}
