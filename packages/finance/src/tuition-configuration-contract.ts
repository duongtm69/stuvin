import { z } from "zod";

export const tuitionAmountSchema = z
  .string()
  .regex(/^(0|[1-9]\d{0,14})(\.\d{1,4})?$/);
const percent = z.string().regex(/^(0|[1-9]\d{0,2})(\.\d{1,2})?$/);
const threshold = z.string().regex(/^(0|[1-9]\d{0,7})(\.\d{1,2})?$/);
const scaled = (value: string | null | undefined, places: number) => {
  if (typeof value !== "string" || !/^\d+(\.\d+)?$/.test(value)) return 0n;
  const [integer, fraction = ""] = value.split(".");
  if (integer!.length > 16 || fraction.length > places) return 0n;
  return (
    BigInt(integer!) * 10n ** BigInt(places) +
    BigInt(fraction.padEnd(places, "0") || "0")
  );
};
const positivePercent = percent.refine(
  (value) => scaled(value, 2) > 0n && scaled(value, 2) <= 10000n,
);
const positiveMoney = tuitionAmountSchema.refine(
  (value) => scaled(value, 4) > 0n,
);
const isoDate = z
  .string()
  .datetime()
  .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/)
  .refine((value) => {
    const date = new Date(value);
    return (
      Number.isFinite(date.getTime()) &&
      date.toISOString().slice(0, 19) === value.slice(0, 19)
    );
  })
  .transform((value) => new Date(value).toISOString());

export const tuitionInstallmentSchema = z
  .object({
    mode: z.enum(["EQUAL", "AMOUNT", "PERCENTAGE"]),
    dueAt: isoDate,
    amount: positiveMoney.nullable(),
    percentage: positivePercent.nullable(),
  })
  .strict()
  .superRefine((value, context) => {
    const valid =
      value.mode === "EQUAL"
        ? value.amount === null && value.percentage === null
        : value.mode === "AMOUNT"
          ? value.amount !== null && value.percentage === null
          : value.amount === null && value.percentage !== null;
    if (!valid)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: "Select exactly one installment allocation mode.",
      });
  });

export const tuitionDiscountSchema = z
  .object({
    category: z.enum([
      "NUMBER_OF_CHILDREN",
      "NUMBER_OF_BOOKINGS",
      "AVERAGE_HOURS_PER_WEEK",
    ]),
    minValue: threshold.refine((value) => scaled(value, 2) > 0n),
    discountType: z.enum(["PERCENTAGE", "FIXED_VALUE"]),
    discountValue: tuitionAmountSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (
      value.category !== "AVERAGE_HOURS_PER_WEEK" &&
      scaled(value.minValue, 2) % 100n !== 0n
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["minValue"],
        message: "Children and booking counts must be whole numbers.",
      });
    }
    const discountUnits = scaled(value.discountValue, 4);
    if (
      value.discountType === "PERCENTAGE" &&
      (discountUnits <= 0n ||
        discountUnits > 1000000n ||
        discountUnits % 100n !== 0n)
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["discountValue"],
        message:
          "The discount percentage must be greater than zero and at most 100.",
      });
    } else if (
      value.discountType === "FIXED_VALUE" &&
      scaled(value.discountValue, 4) <= 0n
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["discountValue"],
        message: "The discount must be greater than zero.",
      });
    }
  });

const fields = z
  .object({
    name: z.string().trim().min(1).max(255),
    description: z.string().trim().max(10000).nullable(),
    currency: z.string().regex(/^[A-Z]{3}$/),
    onlyAllowBookingsViaTuitionLedger: z.boolean(),
    totalTuitionPriceCap: positiveMoney.nullable(),
    registrationFeePerChild: tuitionAmountSchema,
    maxRegistrationFeePerParent: tuitionAmountSchema,
    registrationFeeTiming: z.enum(["AT_FIRST_INSTALLMENT", "AT_CHECKOUT"]),
    noRegistrationFeeIntervalDays: z.number().int().min(0).max(36500),
    installments: z.array(tuitionInstallmentSchema).max(48),
    discounts: z.array(tuitionDiscountSchema).max(50),
  })
  .strict();

export const tuitionConfigurationSchema = fields.superRefine(
  (value, context) => {
    const modes = new Set(value.installments.map((row) => row.mode));
    if (modes.size > 1)
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["installments"],
        message: "Use one allocation mode for the schedule.",
      });
    if (
      modes.has("PERCENTAGE") &&
      value.installments.reduce(
        (sum, row) => sum + scaled(row.percentage!, 2),
        0n,
      ) !== 10000n
    ) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["installments"],
        message: "Installment percentages must total exactly 100.",
      });
    }
    for (let index = 1; index < value.installments.length; index++) {
      if (
        value.installments[index]!.dueAt <= value.installments[index - 1]!.dueAt
      )
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["installments", index, "dueAt"],
          message: "Payment deadlines must be strictly increasing.",
        });
    }
    const seen = new Set<string>();
    value.discounts.forEach((row, index) => {
      const key = `${row.category}:${scaled(row.minValue, 2)}`;
      if (seen.has(key))
        context.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["discounts", index],
          message:
            "A discount threshold may only be specified once per category.",
        });
      seen.add(key);
    });
  },
);
export const tuitionAssignableClassesQuerySchema = z
  .object({
    ledgerId: z.string().min(1).max(200).optional(),
    search: z.string().trim().max(100).default(""),
    cursor: z.string().min(1).max(200).optional(),
  })
  .strict();
const commandKey = z.string().regex(/^[A-Za-z0-9_-]{16,100}$/);
const assignments = z
  .array(z.string().min(1).max(200))
  .max(200)
  .refine((ids) => new Set(ids).size === ids.length);
export const tuitionConfigurationCreateSchema = z
  .object({
    commandKey,
    configuration: tuitionConfigurationSchema,
    assignedClassScheduleIds: assignments,
  })
  .strict();
export const tuitionConfigurationUpdateSchema = z
  .object({
    commandKey,
    expectedVersion: z.number().int().min(0).max(2147483646),
    changes: fields.partial().refine((value) => Object.keys(value).length > 0),
    assignedClassScheduleIds: assignments.optional(),
  })
  .strict();
export const tuitionConfigurationArchiveSchema = z
  .object({
    commandKey,
    expectedVersion: z.number().int().min(0).max(2147483646),
  })
  .strict();
export type TuitionConfiguration = z.infer<typeof tuitionConfigurationSchema>;
export type TuitionConfigurationCreate = z.infer<
  typeof tuitionConfigurationCreateSchema
>;
export type TuitionConfigurationUpdate = z.infer<
  typeof tuitionConfigurationUpdateSchema
>;
export type TuitionConfigurationArchive = z.infer<
  typeof tuitionConfigurationArchiveSchema
>;

export const tuitionConfigurationAcknowledgementSchema = z
  .object({
    success: z.literal(true),
    id: z.string().min(1),
    revisionId: z.string().min(1),
    operation: z.enum(["CREATE", "UPDATE", "ARCHIVE"]),
    commandKey,
    configurationVersion: z.number().int().min(1),
    payloadHash: z.string().regex(/^[a-f0-9]{64}$/),
    replayed: z.boolean(),
  })
  .strict();
export function canonicalConfigurationCommand(value: unknown): string {
  const ordered = (input: unknown): unknown => {
    if (Array.isArray(input)) return input.map(ordered);
    if (input && typeof input === "object")
      return Object.fromEntries(
        Object.entries(input)
          .filter(([, item]) => item !== undefined)
          .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
          .map(([key, item]) => [key, ordered(item)]),
      );
    return input;
  };
  return JSON.stringify(ordered(value));
}
