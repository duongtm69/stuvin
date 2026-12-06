import { describe, expect, it } from "vitest";
import { studioDeadlineCandidates } from "../lib/studio-deadline";
import {
  billingCommandSchema,
  verifyBillingResult,
} from "../lib/enrollment-billing-contract";

describe("Billing deadline and durable acknowledgement contract", () => {
  it("uses the studio timezone instead of the device timezone", () => {
    expect(
      studioDeadlineCandidates("2026-10-20T09:15", "Asia/Ho_Chi_Minh"),
    ).toEqual(["2026-10-20T02:15:00.000Z"]);
  });
  it("does not invent an instant in a DST gap or silently choose a repeated time", () => {
    expect(
      studioDeadlineCandidates("2026-10-04T02:30", "Australia/Sydney"),
    ).toEqual([]);
    expect(
      studioDeadlineCandidates("2026-04-05T02:30", "Australia/Sydney"),
    ).toEqual(["2026-04-04T15:30:00.000Z", "2026-04-04T16:30:00.000Z"]);
    expect(
      studioDeadlineCandidates("2026-11-01T01:30", "America/New_York"),
    ).toEqual(["2026-11-01T05:30:00.000Z", "2026-11-01T06:30:00.000Z"]);
  });
  it("refuses an invalid date or timezone", () => {
    expect(studioDeadlineCandidates("2026-02-30T12:00", "UTC")).toEqual([]);
    expect(() =>
      studioDeadlineCandidates("2026-01-01T12:00", "not-a-timezone"),
    ).toThrow();
  });
  it("requires a matching command, enrollment, payer and exact amount before acknowledging an invoice", () => {
    const command = billingCommandSchema.parse({
      payerCustomerProfileId: "payer",
      financialRelationshipId: null,
      dueAt: null,
      confirmationSource: "STAFF_RECORDED",
      confirmationNote: "Payer billing instructions recorded.",
      amount: "900719925474099.12",
      currency: "USD",
      commandKey: "exact-command-key-123",
      quoteHash: "a".repeat(64),
      confirmed: true,
    });
    const valid = {
      success: true,
      agreementId: "agreement",
      invoiceId: "invoice",
      enrollmentId: "enrollment",
      payerCustomerProfileId: "payer",
      commandKey: command.commandKey,
      quoteHash: command.quoteHash,
      amount: "900719925474099.1200",
      currency: "USD",
      replayed: false,
    };
    expect(verifyBillingResult(valid, command, "enrollment").invoiceId).toBe(
      "invoice",
    );
    for (const patch of [
      { amount: "900719925474099.1300" },
      { commandKey: "different" },
      { enrollmentId: "other" },
      { payerCustomerProfileId: "other" },
      { quoteHash: "b".repeat(64) },
    ]) {
      expect(() =>
        verifyBillingResult({ ...valid, ...patch }, command, "enrollment"),
      ).toThrow("BILLING_ACKNOWLEDGEMENT_MISMATCH");
    }
    expect(() => verifyBillingResult({}, command, "enrollment")).toThrow();
  });
});
