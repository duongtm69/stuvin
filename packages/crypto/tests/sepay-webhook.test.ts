import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifySepayWebhookSignature } from "../src/sepay-webhook.ts";

describe("SePay authenticated timestamp and original bytes", () => {
  const secret = "STUVIN isolated signature fixture",
    now = 1800000000;
  const rawBody = Buffer.from(
    '{ "content": "STUVIN học phí", "transferAmount": 100000 }',
  );
  const sign = (timestamp: string, raw = rawBody) =>
    "sha256=" +
    createHmac("sha256", secret)
      .update(timestamp + ".")
      .update(raw)
      .digest("hex");
  const verify = (
    timestamp: string,
    signature = sign(timestamp),
    body = rawBody,
  ) =>
    verifySepayWebhookSignature({
      timestamp,
      signature,
      rawBody: body,
      secret,
      nowSeconds: now,
    });
  for (const offset of [-300, 0, 300])
    it(`accepts valid authenticated seconds within the inclusive window (${offset})`, () => {
      expect(verify(String(now + offset))).toEqual({ ok: true });
    });
  for (const timestamp of [
    String(now - 301),
    String(now + 301),
    String(now * 1000),
    "NaN",
    "Infinity",
    "1800000000.0",
    "+1800000000",
    " 1800000000",
    "01800000000",
  ])
    it(`rejects noncanonical or expired timestamp ${timestamp}`, () => {
      expect(verify(timestamp).ok).toBe(false);
    });
  it("rejects replacing only the timestamp on a captured valid request", () => {
    expect(verify(String(now), sign(String(now - 600))).ok).toBe(false);
  });
  it("rejects changed JSON bytes even when they parse to the same object", () => {
    expect(
      verify(
        String(now),
        sign(String(now)),
        Buffer.from(JSON.stringify(JSON.parse(rawBody.toString()))),
      ).ok,
    ).toBe(false);
  });
  for (const signature of [
    "",
    "sha256=00",
    "sha512=" + "a".repeat(64),
    "sha256=" + "z".repeat(64),
    "a".repeat(64),
  ])
    it(`rejects malformed signature shape ${signature.slice(0, 12)}`, () => {
      expect(verify(String(now), signature).ok).toBe(false);
    });
  it("rejects missing signing material without logging it", () => {
    expect(
      verifySepayWebhookSignature({
        timestamp: String(now),
        signature: sign(String(now)),
        rawBody,
        secret: "",
        nowSeconds: now,
      }).ok,
    ).toBe(false);
    expect(
      verifySepayWebhookSignature({
        timestamp: undefined,
        signature: undefined,
        rawBody,
        secret,
        nowSeconds: now,
      }).ok,
    ).toBe(false);
  });
});
