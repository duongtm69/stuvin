import { describe, expect, it } from "vitest";
import {
  canonicalConfigurationCommand,
  tuitionAmountSchema,
  tuitionConfigurationSchema,
  tuitionConfigurationUpdateSchema,
} from "../src/tuition-configuration-contract.ts";
const config = {
  name: "Semester",
  description: null,
  currency: "USD",
  onlyAllowBookingsViaTuitionLedger: false,
  totalTuitionPriceCap: null,
  registrationFeePerChild: "0",
  maxRegistrationFeePerParent: "0",
  registrationFeeTiming: "AT_CHECKOUT",
  noRegistrationFeeIntervalDays: 180,
  installments: [],
  discounts: [],
};
const period = (dueAt: string, percentage: string | null) => ({
  mode: "PERCENTAGE",
  dueAt,
  amount: null,
  percentage,
});
describe("Tuition configuration commands preserve exact intent", () => {
  it("accepts exact database boundary digits and rejects floats, exponent notation, separators and overflow", () => {
    expect(tuitionAmountSchema.parse("999999999999999.9999")).toBe(
      "999999999999999.9999",
    );
    for (const value of [
      100.02,
      "1e4",
      "1,000",
      "01",
      "-1",
      "1000000000000000",
      "0.00001",
      "NaN",
      null,
    ])
      expect(tuitionAmountSchema.safeParse(value).success).toBe(false);
  });
  it("sums percentages exactly and rejects gaps, mixed modes and invalid calendar dates", () => {
    const installments = [
      period("2027-01-01T00:00:00Z", "33.33"),
      period("2027-02-01T00:00:00Z", "33.33"),
      period("2027-03-01T00:00:00Z", "33.34"),
    ];
    expect(
      tuitionConfigurationSchema.parse({ ...config, installments })
        .installments[0]?.dueAt,
    ).toBe("2027-01-01T00:00:00.000Z");
    expect(
      tuitionConfigurationSchema.safeParse({
        ...config,
        installments: installments.slice(1),
      }).success,
    ).toBe(false);
    expect(
      tuitionConfigurationSchema.safeParse({
        ...config,
        installments: [
          {
            mode: "EQUAL",
            dueAt: "2027-01-01T00:00:00Z",
            amount: null,
            percentage: null,
          },
          installments[1],
        ],
      }).success,
    ).toBe(false);
    expect(
      tuitionConfigurationSchema.safeParse({
        ...config,
        installments: [period("2027-02-30T00:00:00Z", "100")],
      }).success,
    ).toBe(false);
    expect(
      tuitionConfigurationSchema.safeParse({
        ...config,
        installments: [installments[1], installments[0]],
      }).success,
    ).toBe(false);
  });
  it("rejects ambiguous legacy allocations and malformed refinements without throwing", () => {
    for (const percentage of [null, "bad", "9999999999999999999999", "1e4"]) {
      expect(() =>
        tuitionConfigurationSchema.safeParse({
          ...config,
          installments: [period("2027-01-01T00:00:00Z", percentage)],
        }),
      ).not.toThrow();
      expect(
        tuitionConfigurationSchema.safeParse({
          ...config,
          installments: [period("2027-01-01T00:00:00Z", percentage)],
        }).success,
      ).toBe(false);
    }
    expect(
      tuitionConfigurationSchema.safeParse({
        ...config,
        installments: [
          {
            mode: null,
            amount: null,
            percentage: null,
            dueAt: "2027-01-01T00:00:00Z",
          },
        ],
      }).success,
    ).toBe(false);
  });
  it("rejects duplicate normalized thresholds, fractional child counts and percentage excess precision", () => {
    const discount = {
      category: "NUMBER_OF_CHILDREN",
      minValue: "3",
      discountType: "PERCENTAGE",
      discountValue: "12.3400",
    };
    expect(
      tuitionConfigurationSchema.safeParse({ ...config, discounts: [discount] })
        .success,
    ).toBe(true);
    for (const discounts of [
      [discount, { ...discount, minValue: "3.00" }],
      [{ ...discount, minValue: "3.1" }],
      [{ ...discount, discountValue: "12.345" }],
      [{ ...discount, discountValue: "101" }],
    ])
      expect(
        tuitionConfigurationSchema.safeParse({ ...config, discounts }).success,
      ).toBe(false);
  });
  it("distinguishes omitted collections from explicit clearing and rejects unknown fields and empty changes", () => {
    const command = {
      commandKey: "configuration_123456",
      expectedVersion: 0,
      changes: { name: " Renamed " },
    };
    expect(tuitionConfigurationUpdateSchema.parse(command)).toEqual({
      ...command,
      changes: { name: "Renamed" },
    });
    expect(
      tuitionConfigurationUpdateSchema.parse({
        ...command,
        changes: { installments: [], discounts: [] },
        assignedClassScheduleIds: [],
      }),
    ).toHaveProperty("assignedClassScheduleIds", []);
    expect(
      tuitionConfigurationUpdateSchema.safeParse({ ...command, changes: {} })
        .success,
    ).toBe(false);
    expect(
      tuitionConfigurationUpdateSchema.safeParse({
        ...command,
        changes: { name: "A", currencyCode: "USD" },
      }).success,
    ).toBe(false);
  });
  it("canonicalizes object keys without changing collection order or exact string digits", () => {
    expect(
      canonicalConfigurationCommand({
        z: "100.0200",
        a: { b: 2, a: 1 },
        optional: undefined,
      }),
    ).toBe('{"a":{"a":1,"b":2},"z":"100.0200"}');
    expect(canonicalConfigurationCommand(["2", "1"])).not.toBe(
      canonicalConfigurationCommand(["1", "2"]),
    );
  });
});
