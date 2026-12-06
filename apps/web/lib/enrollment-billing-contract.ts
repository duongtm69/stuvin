import { z } from "zod";

const money = z.string().regex(/^\d+\.\d{4}$/);
export const billingSelectionSchema = z
  .object({
    payerCustomerProfileId: z.string().min(1).max(200),
    financialRelationshipId: z.string().min(1).max(200).nullable(),
    dueAt: z
      .string()
      .datetime()
      .nullable()
      .transform((value) =>
        value === null ? null : new Date(value).toISOString(),
      ),
    confirmationSource: z.literal("STAFF_RECORDED"),
    confirmationNote: z
      .string()
      .trim()
      .min(10)
      .max(2000)
      .refine((value) => Array.from(value).length >= 10),
  })
  .strict();
export const billingCommandSchema = billingSelectionSchema
  .extend({
    amount: z.string().regex(/^(0|[1-9]\d{0,14})(\.\d{1,4})?$/),
    currency: z.string().regex(/^[A-Z]{3}$/),
    quoteHash: z.string().regex(/^[a-f0-9]{64}$/),
    commandKey: z.string().regex(/^[A-Za-z0-9_-]{16,100}$/),
    confirmed: z.literal(true),
  })
  .strict();
export type BillingCommand = z.infer<typeof billingCommandSchema>;
export const savedBillingCommandSchema = z
  .object({ version: z.literal(1), command: billingCommandSchema })
  .strict();
export const billingOptionsSchema = z.object({
  enrollmentId: z.string().min(1),
  studentName: z.string(),
  className: z.string(),
  amount: money,
  currency: z.string().regex(/^[A-Z]{3}$/),
  payers: z.array(
    z.object({
      customerProfileId: z.string().min(1),
      fullName: z.string(),
      financialRelationshipId: z.string().nullable(),
      relationshipType: z.string(),
    }),
  ),
});
export const billingQuoteSchema = billingSelectionSchema
  .extend({
    enrollmentId: z.string().min(1),
    actorId: z.string().min(1),
    studentName: z.string(),
    className: z.string(),
    payerName: z.string(),
    amount: money,
    currency: z.string().regex(/^[A-Z]{3}$/),
    quoteHash: z.string().regex(/^[a-f0-9]{64}$/),
  })
  .strip();
export const billingResultSchema = z.object({
  success: z.literal(true),
  agreementId: z.string().min(1),
  invoiceId: z.string().min(1),
  enrollmentId: z.string().min(1),
  payerCustomerProfileId: z.string().min(1),
  commandKey: z.string(),
  quoteHash: z.string(),
  amount: money,
  currency: z.string().regex(/^[A-Z]{3}$/),
  replayed: z.boolean(),
});
export const billingStorageKey = (viewerId: string, enrollmentId: string) =>
  `STUVIN:enrollment-billing:v1:${viewerId}:${enrollmentId}`;
export function verifyBillingResult(
  raw: unknown,
  command: BillingCommand,
  enrollmentId: string,
) {
  const result = billingResultSchema.parse(raw);
  const [integer, fraction = ""] = command.amount.split(".");
  if (
    result.enrollmentId !== enrollmentId ||
    result.payerCustomerProfileId !== command.payerCustomerProfileId ||
    result.commandKey !== command.commandKey ||
    result.quoteHash !== command.quoteHash ||
    result.currency !== command.currency ||
    result.amount !== `${integer}.${fraction.padEnd(4, "0")}`
  ) {
    throw new Error("BILLING_ACKNOWLEDGEMENT_MISMATCH");
  }
  return result;
}
