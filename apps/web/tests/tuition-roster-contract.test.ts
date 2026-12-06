import { describe, expect, it } from "vitest";
import {
  formatTuitionMoney,
  tuitionPaymentResultSchema,
} from "../lib/tuition-roster-contract";

describe("Tuition display and payment acknowledgement truth", () => {
  it("preserves four decimal places beyond JS float precision without combining currencies", () => {
    expect(formatTuitionMoney("900719925474.1234", "USD", true)).toBe(
      "900,719,925,474.1234 USD",
    );
    expect(formatTuitionMoney("900719925474.1234", "USD", false)).toBe(
      "900.719.925.474,1234 USD",
    );
    expect(formatTuitionMoney("0.0000", "VND", false)).toBe("0 VND");
    expect(formatTuitionMoney("-0.1234", "EUR", true)).toBe("-0.1234 EUR");
    expect(formatTuitionMoney(null, "VND", false)).toBe("Chưa xác định");
    expect(formatTuitionMoney("12.0000", null, false)).toBe("Chưa xác định");
  });
  it("rejects a success body without a durable Payment identity and exact amount/currency", () => {
    expect(
      tuitionPaymentResultSchema.safeParse({ success: true }).success,
    ).toBe(false);
    expect(
      tuitionPaymentResultSchema.safeParse({
        success: true,
        paymentId: "pay",
        invoiceId: "inv",
        amount: 12,
        currency: "USD",
        replayed: false,
      }).success,
    ).toBe(false);
    expect(
      tuitionPaymentResultSchema.safeParse({
        success: true,
        paymentId: "pay",
        invoiceId: "inv",
        amount: "12.0000",
        currency: "USD",
        replayed: false,
      }).success,
    ).toBe(true);
  });
});
