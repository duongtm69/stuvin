import { createHash, randomInt } from "node:crypto";
import { Prisma, prisma, type PrismaClient } from "@stuvin/db";
import { z } from "zod";
import { getCurrencyDecimals } from "./money.ts";

export class EnrollmentBillingError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export const enrollmentBillingSelectionSchema = z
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
export const enrollmentBillingCommandSchema = enrollmentBillingSelectionSchema
  .extend({
    amount: z.string().regex(/^(0|[1-9]\d{0,14})(\.\d{1,4})?$/),
    currency: z.string().regex(/^[A-Z]{3}$/),
    quoteHash: z.string().regex(/^[a-f0-9]{64}$/),
    commandKey: z.string().regex(/^[A-Za-z0-9_-]{16,100}$/),
    confirmed: z.literal(true),
  })
  .strict();
export type EnrollmentBillingSelection = z.infer<
  typeof enrollmentBillingSelectionSchema
>;
export type EnrollmentBillingCommand = z.infer<
  typeof enrollmentBillingCommandSchema
>;

const digest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");
const transactionOptions = {
  isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
  maxWait: 10000,
  timeout: 20000,
} as const;
const error = (code: string, message: string, status = 409): never => {
  throw new EnrollmentBillingError(code, status, message);
};

async function readEnrollment(
  tx: Prisma.TransactionClient,
  organizationId: string,
  enrollmentId: string,
) {
  // Issuance only needs absence of invoice/credit facts. Keep exact Decimal
  // columns outside JSON and read the tenant-matched graph in one round trip.
  const rows = await tx.$queryRaw<
    {
      id: string;
      status: string;
      updatedAt: Date;
      classScheduleId: string;
      customerProfileId: string;
      entitlementId: string | null;
      enrollmentFeeAmountSnapshot: Prisma.Decimal | null;
      enrollmentFeeCurrencySnapshot: string | null;
      pricingSourceType: string | null;
      pricingSourceId: string | null;
      scheduleId: string | null;
      className: string | null;
      scheduleStatus: string | null;
      tuitionLedgerId: string | null;
      studentId: string | null;
      studentName: string | null;
      studentUpdatedAt: Date | null;
      hasInvoice: boolean;
      hasCreditFacts: boolean;
    }[]
  >`
    SELECT e.id,e.status,e."updatedAt",e."classScheduleId",e."customerProfileId",e."entitlementId",
      e."enrollmentFeeAmountSnapshot",e."enrollmentFeeCurrencySnapshot",e."pricingSourceType",e."pricingSourceId",
      c.id AS "scheduleId",c.name AS "className",c.status AS "scheduleStatus",c."tuitionLedgerId",
      s.id AS "studentId",s."fullName" AS "studentName",s."updatedAt" AS "studentUpdatedAt",
      EXISTS (SELECT 1 FROM invoices i WHERE i."organizationId"=e."organizationId" AND i."sourceType"='ENROLLMENT'
        AND (i."sourceId"=e.id OR i."sourceKey" IN ('enrollment:'||e.id||':activation','enrollment:'||e.id))) AS "hasInvoice",
      EXISTS (SELECT 1 FROM credit_ledger_entries l WHERE l."organizationId"=e."organizationId" AND l."sourceId"=e.id
        AND l."sourceType" IN ('CLASS_BOOKING','BOOKING_CANCELLATION')) AS "hasCreditFacts"
    FROM enrollments e
    LEFT JOIN class_schedules c ON c.id=e."classScheduleId" AND c."organizationId"=e."organizationId" AND c."deletedAt" IS NULL
    LEFT JOIN customer_profiles s ON s.id=e."customerProfileId" AND s."organizationId"=e."organizationId"
      AND s."deletedAt" IS NULL AND s."archivedAt" IS NULL AND s.status='ACTIVE'
    WHERE e.id=${enrollmentId} AND e."organizationId"=${organizationId} AND e."deletedAt" IS NULL`;
  const row = rows[0];
  if (!row)
    return error("ENROLLMENT_NOT_FOUND", "Không tìm thấy đăng ký lớp.", 404);
  if (
    row.hasInvoice ||
    row.hasCreditFacts ||
    row.entitlementId ||
    !row.enrollmentFeeAmountSnapshot ||
    row.enrollmentFeeAmountSnapshot.lte(0) ||
    !row.enrollmentFeeCurrencySnapshot ||
    !/^[A-Z]{3}$/.test(row.enrollmentFeeCurrencySnapshot) ||
    !["BOOKED", "ACTIVE", "ATTENDED", "NO_SHOW", "COMPLETED"].includes(
      row.status,
    )
  ) {
    return error(
      "BILLING_REVIEW_REQUIRED",
      "Đăng ký chưa đủ căn cứ để lập hóa đơn mới.",
    );
  }
  if (
    !row.scheduleId ||
    row.className === null ||
    row.scheduleStatus === "CANCELLED" ||
    !row.studentId ||
    row.studentName === null ||
    !row.studentUpdatedAt
  )
    return error(
      "BILLING_PARTICIPANT_UNAVAILABLE",
      "Lớp hoặc hồ sơ học viên không còn hợp lệ.",
    );
  if (row.tuitionLedgerId)
    return error(
      "TUITION_LEDGER_AGREEMENT_REQUIRED",
      "Đăng ký này cần được lập theo thỏa thuận và lịch thu của sổ học phí.",
    );
  if (
    row.pricingSourceType !== "CLASS_SCHEDULE" ||
    row.pricingSourceId !== row.scheduleId
  ) {
    return error(
      "BILLING_PRICING_SOURCE_UNPROVEN",
      "Chưa xác minh được nguồn giá đã chốt của đăng ký.",
    );
  }
  const amount = row.enrollmentFeeAmountSnapshot;
  const currency = row.enrollmentFeeCurrencySnapshot;
  if (amount.lte(0) || amount.decimalPlaces() > getCurrencyDecimals(currency))
    return error(
      "BILLING_PRICE_INVALID",
      "Giá đã chốt không phù hợp với tiền tệ của hóa đơn.",
    );
  return {
    enrollment: {
      id: row.id,
      status: row.status,
      updatedAt: row.updatedAt,
      pricingSourceType: row.pricingSourceType,
      pricingSourceId: row.pricingSourceId,
    },
    student: {
      id: row.studentId,
      fullName: row.studentName,
      updatedAt: row.studentUpdatedAt,
    },
    schedule: { id: row.scheduleId, name: row.className },
    amount,
    currency,
  };
}

async function payers(
  tx: Prisma.TransactionClient,
  organizationId: string,
  studentId: string,
) {
  const now = new Date();
  return tx.customerRelationship.findMany({
    where: {
      organizationId,
      relatedCustomerId: studentId,
      status: "ACTIVE",
      deletedAt: null,
      isFinancialContact: true,
      effectiveDate: { lte: now },
      OR: [{ endDate: null }, { endDate: { gt: now } }],
      customer: {
        organizationId,
        status: "ACTIVE",
        archivedAt: null,
        deletedAt: null,
      },
    },
    select: {
      id: true,
      customerId: true,
      relationshipType: true,
      effectiveDate: true,
      endDate: true,
      updatedAt: true,
      customer: { select: { fullName: true, updatedAt: true } },
    },
    orderBy: { id: "asc" },
  });
}

async function quotation(
  tx: Prisma.TransactionClient,
  organizationId: string,
  actorId: string,
  enrollmentId: string,
  selection: EnrollmentBillingSelection,
) {
  const context = await readEnrollment(tx, organizationId, enrollmentId);
  let relationship: Awaited<ReturnType<typeof payers>>[number] | null = null;
  let payerName = context.student.fullName;
  if (selection.payerCustomerProfileId === context.student.id) {
    if (selection.financialRelationshipId !== null)
      return error(
        "BILLING_PAYER_INVALID",
        "Học viên tự thanh toán không sử dụng quan hệ tài chính.",
        400,
      );
  } else {
    relationship =
      (await payers(tx, organizationId, context.student.id)).find(
        (row) =>
          row.id === selection.financialRelationshipId &&
          row.customerId === selection.payerCustomerProfileId,
      ) ?? null;
    if (!relationship)
      return error(
        "BILLING_PAYER_INVALID",
        "Người thanh toán chưa có quan hệ tài chính hợp lệ với học viên.",
      );
    payerName = relationship.customer.fullName;
  }
  const snapshot = {
    schemaVersion: 1,
    confirmationSource: selection.confirmationSource,
    organizationId,
    actorId,
    enrollmentId,
    enrollmentStatus: context.enrollment.status,
    enrollmentUpdatedAt: context.enrollment.updatedAt.toISOString(),
    classScheduleId: context.schedule.id,
    className: context.schedule.name,
    studentCustomerProfileId: context.student.id,
    studentName: context.student.fullName,
    studentUpdatedAt: context.student.updatedAt.toISOString(),
    payerCustomerProfileId: selection.payerCustomerProfileId,
    payerName,
    financialRelationshipId: selection.financialRelationshipId,
    financialRelationship: relationship
      ? {
          type: relationship.relationshipType,
          effectiveDate: relationship.effectiveDate.toISOString(),
          endDate: relationship.endDate?.toISOString() ?? null,
          updatedAt: relationship.updatedAt.toISOString(),
          payerUpdatedAt: relationship.customer.updatedAt.toISOString(),
        }
      : null,
    amount: context.amount.toFixed(4),
    currency: context.currency,
    pricingSourceType: context.enrollment.pricingSourceType!,
    pricingSourceId: context.enrollment.pricingSourceId!,
    dueAt: selection.dueAt,
    confirmationNote: selection.confirmationNote,
  };
  return { context, snapshot, quoteHash: digest(snapshot) };
}

/** Issues an enrollment invoice from frozen pricing and explicit staff-recorded payer instructions. */
export class EnrollmentBillingService {
  constructor(private readonly db: PrismaClient = prisma) {}

  async options(organizationId: string, enrollmentId: string) {
    return this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.current_organization_id', ${organizationId}, true)`;
      const context = await readEnrollment(tx, organizationId, enrollmentId);
      const related = await payers(tx, organizationId, context.student.id);
      return {
        enrollmentId,
        studentName: context.student.fullName,
        className: context.schedule.name,
        amount: context.amount.toFixed(4),
        currency: context.currency,
        payers: [
          {
            customerProfileId: context.student.id,
            fullName: context.student.fullName,
            financialRelationshipId: null,
            relationshipType: "SELF",
          },
          ...related.map((row) => ({
            customerProfileId: row.customerId,
            fullName: row.customer.fullName,
            financialRelationshipId: row.id,
            relationshipType: row.relationshipType,
          })),
        ],
      };
    }, transactionOptions);
  }

  async quote(
    organizationId: string,
    actorId: string,
    enrollmentId: string,
    value: EnrollmentBillingSelection,
  ) {
    const selection = enrollmentBillingSelectionSchema.parse(value);
    return this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.current_organization_id', ${organizationId}, true)`;
      const quote = await quotation(
        tx,
        organizationId,
        actorId,
        enrollmentId,
        selection,
      );
      return { ...quote.snapshot, quoteHash: quote.quoteHash };
    }, transactionOptions);
  }

  async issue(
    organizationId: string,
    actorId: string,
    enrollmentId: string,
    value: EnrollmentBillingCommand,
  ) {
    const command = enrollmentBillingCommandSchema.parse(value);
    const selection = enrollmentBillingSelectionSchema.parse({
      payerCustomerProfileId: command.payerCustomerProfileId,
      financialRelationshipId: command.financialRelationshipId,
      dueAt: command.dueAt,
      confirmationSource: command.confirmationSource,
      confirmationNote: command.confirmationNote,
    });
    const amount = new Prisma.Decimal(command.amount);
    if (
      amount.lte(0) ||
      amount.decimalPlaces() > getCurrencyDecimals(command.currency)
    )
      return error(
        "BILLING_PRICE_INVALID",
        "Số tiền không phù hợp với tiền tệ của hóa đơn.",
        400,
      );
    const intentHash = digest([
      organizationId,
      actorId,
      enrollmentId,
      selection,
      amount.toFixed(4),
      command.currency,
      command.quoteHash,
    ]);
    try {
      return await this.db.$transaction(
        async (tx) => {
          await tx.$executeRaw`SELECT set_config('app.current_organization_id', ${organizationId}, true)`;
          const commandIdentity = `enrollment-billing:${digest([organizationId, command.commandKey])}`;
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${commandIdentity}, 0))`;
          const existing = await tx.enrollmentBillingAgreement.findFirst({
            where: { organizationId, commandKey: command.commandKey },
          });
          if (existing) {
            if (existing.intentHash !== intentHash)
              return error(
                "BILLING_COMMAND_CONFLICT",
                "Mã xác nhận đã được sử dụng với nội dung khác.",
              );
            return {
              success: true as const,
              agreementId: existing.id,
              invoiceId: existing.invoiceId,
              enrollmentId: existing.enrollmentId,
              payerCustomerProfileId: existing.payerCustomerProfileId,
              commandKey: existing.commandKey,
              quoteHash: existing.quoteHash,
              amount: existing.amount.toFixed(4),
              currency: existing.currency,
              replayed: true,
            };
          }
          const locked = await tx.$queryRaw<
            { id: string; classScheduleId: string; customerProfileId: string }[]
          >`
          SELECT id,"classScheduleId","customerProfileId" FROM enrollments WHERE id=${enrollmentId} AND "organizationId"=${organizationId} FOR UPDATE`;
          if (!locked[0])
            return error(
              "ENROLLMENT_NOT_FOUND",
              "Không tìm thấy đăng ký lớp.",
              404,
            );
          await tx.$queryRaw`SELECT id FROM class_schedules WHERE id=${locked[0].classScheduleId} AND "organizationId"=${organizationId} FOR SHARE`;
          const customerIds = [
            ...new Set([
              locked[0].customerProfileId,
              selection.payerCustomerProfileId,
            ]),
          ].sort();
          await tx.$queryRaw`SELECT id FROM customer_profiles WHERE "organizationId"=${organizationId} AND id IN (${Prisma.join(customerIds)}) ORDER BY id FOR SHARE`;
          if (selection.financialRelationshipId)
            await tx.$queryRaw`SELECT id FROM customer_relationships WHERE id=${selection.financialRelationshipId} AND "organizationId"=${organizationId} FOR SHARE`;
          const quote = await quotation(
            tx,
            organizationId,
            actorId,
            enrollmentId,
            selection,
          );
          if (
            quote.quoteHash !== command.quoteHash ||
            !quote.context.amount.eq(amount) ||
            quote.context.currency !== command.currency
          )
            return error(
              "BILLING_QUOTE_CHANGED",
              "Thông tin lập hóa đơn đã thay đổi. Vui lòng xem lại và xác nhận.",
            );
          const alphabet = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
          const paymentCode = `STV${Array.from({ length: 10 }, () => alphabet[randomInt(alphabet.length)]).join("")}`;
          const invoice = await tx.invoice.create({
            data: {
              organizationId,
              customerProfileId: selection.payerCustomerProfileId,
              sourceType: "ENROLLMENT",
              sourceId: enrollmentId,
              sourceKey: `enrollment:${enrollmentId}:activation`,
              amount,
              currency: command.currency,
              description: `Học phí lớp ${quote.context.schedule.name}`.slice(
                0,
                500,
              ),
              pricingSourceType: quote.snapshot.pricingSourceType,
              pricingSourceId: quote.snapshot.pricingSourceId,
              dueAt: selection.dueAt ? new Date(selection.dueAt) : null,
              paymentCode,
              lines: {
                create: {
                  description: `Học phí ${quote.context.schedule.name}`.slice(
                    0,
                    500,
                  ),
                  quantity: 1,
                  unitAmount: amount,
                  lineTotal: amount,
                  currency: command.currency,
                  pricingSourceType: quote.snapshot.pricingSourceType,
                  pricingSourceId: quote.snapshot.pricingSourceId,
                },
              },
            },
          });
          const agreement = await tx.enrollmentBillingAgreement.create({
            data: {
              organizationId,
              enrollmentId,
              studentCustomerProfileId: quote.context.student.id,
              payerCustomerProfileId: selection.payerCustomerProfileId,
              financialRelationshipId: selection.financialRelationshipId,
              invoiceId: invoice.id,
              amount,
              currency: command.currency,
              pricingSourceType: quote.snapshot.pricingSourceType,
              pricingSourceId: quote.snapshot.pricingSourceId,
              dueAt: invoice.dueAt,
              recordedByUserId: actorId,
              confirmationSource: selection.confirmationSource,
              confirmationNote: selection.confirmationNote,
              snapshot: quote.snapshot,
              quoteHash: quote.quoteHash,
              intentHash,
              commandKey: command.commandKey,
            },
          });
          await tx.auditLogBusiness.create({
            data: {
              organizationId,
              actorId,
              entity: "Invoice",
              entityId: invoice.id,
              action: "ENROLLMENT_BILLING_RECORDED",
              metadata: {
                agreementId: agreement.id,
                enrollmentId,
                payerCustomerProfileId: selection.payerCustomerProfileId,
                amount: amount.toFixed(4),
                currency: command.currency,
                intentHash,
              },
            },
          });
          await tx.outboxEvent.create({
            data: {
              organizationId,
              eventType: "billing.enrollment_invoice_issued",
              aggregateType: "INVOICE",
              aggregateId: invoice.id,
              idempotencyKey: commandIdentity,
              status: "PENDING",
              payload: {
                enrollmentId,
                invoiceId: invoice.id,
                agreementId: agreement.id,
                amount: amount.toFixed(4),
                currency: command.currency,
              },
            },
          });
          return {
            success: true as const,
            agreementId: agreement.id,
            invoiceId: invoice.id,
            enrollmentId: agreement.enrollmentId,
            payerCustomerProfileId: agreement.payerCustomerProfileId,
            commandKey: agreement.commandKey,
            quoteHash: agreement.quoteHash,
            amount: amount.toFixed(4),
            currency: command.currency,
            replayed: false,
          };
        },
        { maxWait: 10000, timeout: 20000 },
      );
    } catch (caught) {
      if (
        caught instanceof Prisma.PrismaClientKnownRequestError &&
        ["P2002", "P2034"].includes(caught.code)
      )
        return error(
          "BILLING_CONCURRENT_CHANGE",
          "Một yêu cầu khác đã cập nhật đăng ký. Đối chiếu lại cùng mã xác nhận.",
        );
      throw caught;
    }
  }
}
