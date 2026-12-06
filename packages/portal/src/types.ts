import { z } from "zod";

export interface TenantContext {
  organizationId: string;
  userId: string;
  /** Actual authenticated session; required for customer appointment checkout. */
  sessionId?: string;
  permissions: string[];
  role?: string;
}

// -------------------------------------------------------------
// Domain Error Hierarchy
// -------------------------------------------------------------
export class PortalDomainError extends Error {
  public readonly code: string;
  public readonly statusCode: number;

  constructor(message: string, code = "PORTAL_DOMAIN_ERROR", statusCode = 400) {
    super(message);
    this.name = "PortalDomainError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

export class PortalNotFoundError extends PortalDomainError {
  constructor(message = "Resource not found", code = "PORTAL_NOT_FOUND") {
    super(message, code, 404);
    this.name = "PortalNotFoundError";
  }
}

export class PortalAccessDeniedError extends PortalDomainError {
  constructor(
    message = "Access denied to portal",
    code = "PORTAL_ACCESS_DENIED",
  ) {
    super(message, code, 403);
    this.name = "PortalAccessDeniedError";
  }
}

export class DependentUnauthorizedError extends PortalDomainError {
  constructor(
    message = "Not authorized to act on behalf of this dependent",
    code = "DEPENDENT_UNAUTHORIZED",
  ) {
    super(message, code, 403);
    this.name = "DependentUnauthorizedError";
  }
}

export class HoldExpiredError extends PortalDomainError {
  constructor(message = "Booking hold has expired", code = "HOLD_EXPIRED") {
    super(message, code, 400);
    this.name = "HoldExpiredError";
  }
}

export class IdempotencyConflictError extends PortalDomainError {
  constructor(
    message = "Idempotency conflict: same key used with different payload",
    code = "IDEMPOTENCY_CONFLICT",
  ) {
    super(message, code, 409);
    this.name = "IdempotencyConflictError";
  }
}

export class PortalConcurrencyError extends PortalDomainError {
  constructor(
    message = "Concurrent modification detected",
    code = "PORTAL_CONCURRENCY_CONFLICT",
  ) {
    super(message, code, 409);
    this.name = "PortalConcurrencyError";
  }
}

// -------------------------------------------------------------
// DTOs & Schemas
// -------------------------------------------------------------
export const PortalAccessRoleSchema = z.enum(["SELF", "GUARDIAN", "PAYER"]);
export type PortalAccessRole = z.infer<typeof PortalAccessRoleSchema>;

export const PortalAccessStatusSchema = z.enum([
  "ACTIVE",
  "SUSPENDED",
  "REVOKED",
]);
export type PortalAccessStatus = z.infer<typeof PortalAccessStatusSchema>;

export const CheckoutSessionTypeSchema = z.enum([
  "CLASS_ENROLLMENT",
  "APPOINTMENT",
  "MEMBERSHIP_OR_PACK",
]);
export type CheckoutSessionType = z.infer<typeof CheckoutSessionTypeSchema>;

export const CheckoutSessionStatusSchema = z.enum([
  "PENDING",
  "HELD",
  "COMPLETED",
  "EXPIRED",
  "CANCELLED",
  "FAILED",
]);
export type CheckoutSessionStatus = z.infer<typeof CheckoutSessionStatusSchema>;

export const CreatePortalAccessSchema = z.object({
  customerProfileId: z.string().min(1),
  accessRole: PortalAccessRoleSchema.default("SELF"),
});
export type CreatePortalAccessDTO = z.infer<typeof CreatePortalAccessSchema>;

export const BookClassSchema = z.object({
  customerProfileId: z.string().min(1),
  participantCustomerProfileId: z.string().optional(),
  studentId: z.string().optional(),
  classScheduleId: z.string().min(1),
  classSessionId: z.string().optional(),
  spotId: z.string().optional(),
  useCredit: z.boolean().default(true),
  allowWaitlist: z.boolean().default(false).optional(),
  idempotencyKey: z.string().min(1).optional(),
});
export type BookClassDTO = z.infer<typeof BookClassSchema>;

export const BookAppointmentSchema = z
  .object({
    catalogQuoteId: z.string().min(1).optional(),
    catalogQuoteHash: z.string().regex(/^[a-f0-9]{64}$/).optional(),
    customerProfileId: z.string().trim().min(1).max(200),
    participantCustomerProfileId: z.string().trim().min(1).max(200).optional(),
    studentId: z.string().trim().min(1).max(200).optional(),
    offeringId: z.string().trim().min(1).max(200),
    instructorId: z.string().trim().min(1).max(200),
    locationId: z.string().trim().min(1).max(200),
    roomId: z.string().trim().min(1).max(200).optional(),
    resourceIds: z
      .array(z.string().trim().min(1).max(200).max(200))
      .max(50)
      .refine((ids) => new Set(ids).size === ids.length, "Duplicate resource")
      .optional(),
    startTime: z.string().datetime({ offset: true }),
    endTime: z.string().datetime({ offset: true }),
    holdDurationSeconds: z.number().int().min(60).max(3600).default(900),
    idempotencyKey: z.string().trim().min(1).max(200).optional(),
    notes: z.string().trim().max(1000).optional(),
  })
  .refine(
    (input) =>
      !input.studentId ||
      !input.participantCustomerProfileId ||
      input.studentId === input.participantCustomerProfileId,
    "Participant selectors must match",
  );
export type BookAppointmentDTO = z.infer<typeof BookAppointmentSchema>;

export const CancelBookingSchema = z.object({
  customerProfileId: z.string().trim().min(1).max(200),
  bookingType: z.enum(["CLASS_ENROLLMENT", "APPOINTMENT"]),
  bookingId: z.string().trim().min(1).max(200),
  reason: z.string().trim().min(1).max(255).optional(),
  idempotencyKey: z.string().trim().min(1).max(200).optional(),
});
export type CancelBookingDTO = z.infer<typeof CancelBookingSchema>;

export const CreateCheckoutSessionSchema = z.object({
  customerProfileId: z.string().min(1),
  studentId: z.string().optional(),
  sessionType: CheckoutSessionTypeSchema,
  offeringId: z.string().optional(),
  offeringPriceId: z.string().optional(),
  expectedOfferingType: z.literal('CREDIT_PACK').optional(),
  expectedOfferingVersion: z.number().int().positive().optional(),
  classScheduleId: z.string().optional(),
  classSessionId: z.string().optional(),
  appointmentId: z.string().optional(),
  idempotencyKey: z.string().min(1),
});
export type CreateCheckoutSessionDTO = z.infer<
  typeof CreateCheckoutSessionSchema
>;

export const ConfirmCheckoutSessionSchema = z.object({
  sessionId: z.string().min(1),
  paymentProvider: z.string().default("SEPAY"),
  providerReference: z.string().optional(),
  idempotencyKey: z.string().min(1).optional(),
});
export type ConfirmCheckoutSessionDTO = z.infer<
  typeof ConfirmCheckoutSessionSchema
>;
