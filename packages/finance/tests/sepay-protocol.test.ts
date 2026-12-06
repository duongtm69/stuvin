import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { encrypt } from "@stuvin/crypto";
import { SepayAdapter } from "../src/sepay.adapter.ts";

const secret = "STUVIN isolated SePay protocol fixture";
const key = Buffer.alloc(32, 7);
const context = {
  organizationId: "sepay_protocol_org",
  providerAccountId: "sepay_protocol_account",
  provider: "SEPAY",
};
const encrypted = encrypt(secret, key, "test-v1", context);
const payload = {
  id: 92704,
  gateway: "Vietcombank",
  transactionDate: "2026-10-21T11:08:33+07:00",
  accountNumber: "1017588888",
  subAccount: "",
  code: "STV23456789AB",
  content: "STV23456789AB chuyen tien",
  transferType: "in",
  transferAmount: 5000000,
  accumulated: 105000000,
  referenceCode: "FT24012345678",
};
const sign = (raw: Buffer, timestamp: string) =>
  "sha256=" +
  createHmac("sha256", secret)
    .update(timestamp + ".")
    .update(raw)
    .digest("hex");
const verify = (
  raw: Buffer,
  timestamp: string,
  signature = sign(raw, timestamp),
) =>
  new SepayAdapter().verifyAndParse(
    raw,
    { "x-sepay-timestamp": timestamp, "x-sepay-signature": signature },
    encrypted,
    key,
    context.providerAccountId,
    context.organizationId,
  );

describe("SePay provider protocol with actual signatures and encrypted tenant credential", () => {
  it("accepts official seconds timestamp, prefixed signature and accountNumber payload", () => {
    const raw = Buffer.from(JSON.stringify(payload));
    const payment = verify(raw, String(Math.floor(Date.now() / 1000)));
    expect(payment.externalTransactionId).toBe("92704");
    expect(payment.amount).toBe(5000000);
    expect(payment.currency).toBe("VND");
    expect(payment.paymentCode).toBe("STV23456789AB");
    expect(payment.receivedAt.toISOString()).toBe("2026-10-21T04:08:33.000Z");
  });
  it("rejects the former body-only signature with a fresh unsigned millisecond timestamp", () => {
    const raw = Buffer.from(
      JSON.stringify({ ...payload, bankAccountNumber: payload.accountNumber }),
    );
    const signature = createHmac("sha256", secret).update(raw).digest("hex");
    expect(() => verify(raw, String(Date.now()), signature)).toThrow();
  });
  it("authenticates timestamp so an old valid body cannot be retimed into a new request", () => {
    const raw = Buffer.from(JSON.stringify(payload));
    const old = String(Math.floor(Date.now() / 1000) - 3600);
    expect(() =>
      verify(raw, String(Math.floor(Date.now() / 1000)), sign(raw, old)),
    ).toThrow();
  });
  for (const offset of [-301, 301])
    it(`rejects a correctly signed timestamp outside the allowed window (${offset})`, () => {
      const raw = Buffer.from(JSON.stringify(payload));
      expect(() =>
        verify(raw, String(Math.floor(Date.now() / 1000) + offset)),
      ).toThrow();
    });
  it("verifies original bytes rather than reparsing and serializing JSON", () => {
    const raw = Buffer.from(JSON.stringify(payload, null, 2));
    const timestamp = String(Math.floor(Date.now() / 1000));
    expect(verify(raw, timestamp).amount).toBe(5000000);
    expect(() =>
      verify(
        Buffer.from(JSON.stringify(payload)),
        timestamp,
        sign(raw, timestamp),
      ),
    ).toThrow();
  });
  it("keeps encrypted tenant credential bound to the configured studio/account", () => {
    const raw = Buffer.from(JSON.stringify(payload)),
      timestamp = String(Math.floor(Date.now() / 1000));
    expect(() =>
      new SepayAdapter().verifyAndParse(
        raw,
        {
          "x-sepay-timestamp": timestamp,
          "x-sepay-signature": sign(raw, timestamp),
        },
        encrypted,
        key,
        context.providerAccountId,
        "another_studio",
      ),
    ).toThrow();
  });
  for (const amount of [0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])
    it(`rejects an invalid or inexact signed VND amount (${amount})`, () => {
      const raw = Buffer.from(
        JSON.stringify({ ...payload, transferAmount: amount }),
      );
      expect(() =>
        verify(raw, String(Math.floor(Date.now() / 1000))),
      ).toThrow();
    });
  it("rejects ambiguous receiving account aliases even when the body is correctly signed", () => {
    const raw = Buffer.from(
      JSON.stringify({ ...payload, bankAccountNumber: "another-account" }),
    );
    expect(() => verify(raw, String(Math.floor(Date.now() / 1000)))).toThrow();
  });
});
