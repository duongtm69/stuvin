import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, vi } from "vitest";
import { NextRequest } from "next/server";
import { PrismaClient, prisma } from "@stuvin/db";
import {
  EmailJournalError,
  EmailReceiptService,
  EmailJournalMaintenance,
  EmailHistoryRetention,
} from "@stuvin/notification";
import {
  customerFixture,
  isolatedCustomerFixtureEnabled,
} from "./helpers/customer-fixture";
import { emailDeliveryFixture } from "./helpers/email-delivery-fixture";

const { context } = await vi.hoisted(async () => {
  const { AsyncLocalStorage } = await import("node:async_hooks");
  return { context: new AsyncLocalStorage<Headers>() };
});
vi.mock("next/headers", () => ({
  headers: async () => context.getStore() ?? new Headers(),
}));
import { createTuitionReceiptRoute } from "../lib/tuition-receipt-api";
import { drainedTest } from "./helpers/drained-test";

describe.skipIf(!isolatedCustomerFixtureEnabled)(
  "Tuition receipts: actual cookie, payment, tenant transaction, encrypted journal and loopback HTTP",
  () => {
    const { it, drain } = drainedTest();
    const fixture = customerFixture(),
      foreign = customerFixture();
    const f = fixture.state,
      db = f.db,
      scope = { organizationId: f.organizationId };
    const mail = emailDeliveryFixture("tuition_receipt");
    const owner = new PrismaClient({
      datasourceUrl: process.env.DATABASE_URL!,
    });
    const fault = `tuition_receipt_fault_${randomUUID().replaceAll("-", "")}`;
    const post = createTuitionReceiptRoute(() => mail.runtime);
    const receiptPrefix = `tuition_receipt_${f.organizationId}_`;
    const secret = `whsec_${randomBytes(32).toString("base64")}`;
    async function delivered(dispatchId: string, recipient = f.email) {
      const row = await db.emailDispatch.findUniqueOrThrow({
        where: { id: dispatchId },
      });
      const raw = Buffer.from(
        JSON.stringify({
          type: "email.delivered",
          created_at: new Date().toISOString(),
          data: {
            email_id: row.providerMessageId,
            created_at: row.firstAttemptAt!.toISOString(),
            to: [recipient],
            tags: { stuvin_journal: row.deliveryKey },
          },
        }),
      );
      const id = `${receiptPrefix}${randomUUID()}`,
        timestamp = String(Math.floor(Date.now() / 1000));
      return new EmailReceiptService({ currentSecret: secret }).handle(raw, {
        id,
        timestamp,
        signature: `v1,${createHmac(
          "sha256",
          Buffer.from(secret.slice(6), "base64"),
        )
          .update(`${id}.${timestamp}.`)
          .update(raw)
          .digest("base64")}`,
      });
    }
    let enrollmentId = "",
      invoiceId = "",
      paymentId = "";
    const roleId = `receipt_role_${f.organizationId}`;

    async function permissions(permissions: string[]) {
      await db.organization.update({
        where: { id: f.organizationId },
        data: {
          settings: {
            customRoles: [
              { id: roleId, name: "STUVIN Receipt Operator", permissions },
            ],
          },
        },
      });
    }
    async function dropFault() {
      await owner.$executeRawUnsafe(
        `DROP TRIGGER IF EXISTS ${fault} ON audit_logs_business`,
      );
      await owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS ${fault}()`);
    }
    async function cleanFacts() {
      await dropFault();
      await db.emailDispatchProviderReceipt.deleteMany({
        where: { eventId: { startsWith: receiptPrefix } },
      });
      await db.emailDispatch.deleteMany({ where: scope });
      await db.adminAuditLog.deleteMany({
        where: {
          targetOrgId: f.organizationId,
          actorId: "system:email-history-retention",
        },
      });
      await db.auditLogBusiness.deleteMany({ where: scope });
      await db.paymentTransaction.deleteMany({ where: scope });
      await db.refund.deleteMany({ where: scope });
      await db.payment.deleteMany({ where: scope });
      await db.invoice.deleteMany({ where: scope });
      await db.customerProfile.deleteMany({
        where: { ...scope, id: { not: f.customerId } },
      });
    }
    async function call(
      options: {
        id?: string;
        org?: string;
        origin?: string;
        cookie?: string;
        handler?: typeof post;
      } = {},
    ) {
      const headers = new Headers({
        cookie: options.cookie ?? f.cookie,
        "x-org-id": options.org ?? f.organizationId,
        origin: options.origin ?? "http://localhost:4000",
      });
      const id = options.id ?? enrollmentId;
      const req = new NextRequest(
        `http://localhost:4000/api/classes/tuition/${id}/send-receipt`,
        { method: "POST", headers },
      );
      return context.run(headers, () =>
        (options.handler ?? post)(req, { params: Promise.resolve({ id }) }),
      );
    }
    beforeAll(async () => {
      await fixture.setup();
      await foreign.setup();
      await mail.setup();
      expect(await prisma.$queryRaw`SELECT current_user`).toEqual([
        { current_user: "stuvin_app" },
      ]);
      enrollmentId = (await db.enrollment.findFirstOrThrow({ where: scope }))
        .id;
      await db.membership.create({
        data: {
          ...scope,
          userId: f.userId,
          role: "ADMIN",
          customRoleId: roleId,
        },
      });
    }, 30000);
    beforeEach(async () => {
      await drain();
      await cleanFacts();
      await permissions(["finance.write"]);
      await db.customerProfile.update({
        where: { id: f.customerId },
        data: { email: f.email, deletedAt: null },
      });
      await db.enrollment.update({
        where: { id: enrollmentId },
        data: { status: "ATTENDED" },
      });
      const nonce = randomUUID().replaceAll("-", "");
      invoiceId = (
        await db.invoice.create({
          data: {
            ...scope,
            customerProfileId: f.customerId,
            sourceType: "ENROLLMENT",
            sourceId: enrollmentId,
            sourceKey: `enrollment:${enrollmentId}:activation`,
            amount: "12345.67",
            currency: "USD",
            description: "STUVIN Actual Receipt Fixture",
            pricingSourceType: "CLASS_SCHEDULE",
            pricingSourceId: f.scheduleId,
            status: "PAID",
            paymentCode: `STV${nonce}`,
            paidAt: new Date("2026-10-19T09:08:07Z"),
          },
        })
      ).id;
      paymentId = (
        await db.payment.create({
          data: {
            ...scope,
            invoiceId,
            amount: "12345.67",
            provider: "MANUAL",
            externalTransactionId: `receipt:${nonce}`,
            receivedAt: new Date("2026-10-19T09:08:07Z"),
            metadata: { confirmedBy: f.userId },
          },
        })
      ).id;
      mail.wire.length = 0;
      mail.setMode("accept");
    });
    afterAll(async () => {
      await drain();
      await cleanFacts();
      await owner.$disconnect();
      await fixture.cleanup();
      await foreign.cleanup();
      await mail.cleanup();
    }, 30000);

    it("commits an encrypted command and audit before HTTP; concurrent replay cannot create or send twice", async () => {
      const responses = await Promise.all([call(), call(), call()]);
      const bodies = await Promise.all(responses.map((r) => r.json()));
      expect(responses.map((r) => r.status)).toEqual([202, 202, 202]);
      expect(new Set(bodies.map((b) => b.logId)).size).toBe(1);
      expect(bodies[0]).toMatchObject({
        queued: true,
        success: false,
        status: "PENDING",
        deliveryConfirmed: false,
      });
      expect(responses[0]!.headers.get("cache-control")).toBe(
        "private, no-store",
      );
      const [dispatchCount, auditCount, row] = await Promise.all([
        db.emailDispatch.count({ where: scope }),
        db.auditLogBusiness.count({
          where: { ...scope, action: "TUITION_RECEIPT_QUEUED" },
        }),
        db.emailDispatch.findUniqueOrThrow({ where: { id: bodies[0].logId } }),
      ]);
      expect(dispatchCount).toBe(1);
      expect(auditCount).toBe(1);
      expect(row.payloadCiphertext).not.toContain(f.email);
      expect(mail.wire).toHaveLength(0);
      await mail.runtime.journal.dispatch(
        { kind: "TENANT", organizationId: f.organizationId },
        row.id,
        mail.runtime.transport!,
      );
      expect(mail.wire).toHaveLength(1);
      expect(mail.wire[0]!.committed).toBe(true);
      expect(mail.wire[0]!.body.to).toEqual([f.email]);
      expect(mail.wire[0]!.body.text).toContain("12345.6700 USD");
      expect(mail.wire[0]!.body.text).toContain(paymentId);
      expect(mail.wire[0]!.body.text).not.toContain("2200000");
      expect(await (await call()).json()).toMatchObject({
        logId: row.id,
        status: "SENT",
        deliveryConfirmed: false,
      });
      expect(mail.wire).toHaveLength(1);
      expect(
        (await db.enrollment.findUniqueOrThrow({ where: { id: enrollmentId } }))
          .status,
      ).toBe("ATTENDED");
    });
    it("uses the invoice payer, including a parent, without sending to the participant as fallback", async () => {
      const payer = await db.customerProfile.create({
        data: {
          ...scope,
          fullName: "STUVIN Parent",
          email: "parent@example.invalid",
        },
      });
      await db.invoice.update({
        where: { id: invoiceId },
        data: { customerProfileId: payer.id },
      });
      const response = await call();
      expect(response.status).toBe(202);
      const result = await response.json();
      await mail.runtime.journal.dispatch(
        { kind: "TENANT", organizationId: f.organizationId },
        result.logId,
        mail.runtime.transport!,
      );
      expect(mail.wire[0]!.body.to).toEqual(["parent@example.invalid"]);
      expect(mail.wire[0]!.body.text).toContain("STUVIN Parent");
    });
    it("confirms delivery only from a signed receipt and retains replay identity after the approved 180-day purge", async () => {
      const queued = await (await call()).json();
      await mail.runtime.journal.dispatch(
        { kind: "TENANT", organizationId: f.organizationId },
        queued.logId,
        mail.runtime.transport!,
      );
      expect(await delivered(queued.logId)).toEqual({ status: "APPLIED" });
      expect(await (await call()).json()).toMatchObject({
        logId: queued.logId,
        status: "DELIVERED",
        deliveryConfirmed: true,
      });
      const old = new Date(Date.now() - 181 * 86400_000);
      await db.emailDispatch.update({
        where: { id: queued.logId },
        data: { payloadExpiresAt: old },
      });
      await new EmailJournalMaintenance().run(
        { kind: "TENANT", organizationId: f.organizationId },
        queued.logId,
      );
      await db.emailDispatch.update({
        where: { id: queued.logId },
        data: { historyClosedAt: old },
      });
      await db.$executeRaw`UPDATE public.email_dispatch_provider_receipts SET "receivedAt"=${old},"processedAt"=${old},"updatedAt"=${old} WHERE "dispatchId"=${queued.logId}`;
      expect(await new EmailHistoryRetention().run(1)).toMatchObject({
        journals: 1,
      });
      expect(
        await db.emailDispatch.findUnique({ where: { id: queued.logId } }),
      ).toMatchObject({
        payloadCiphertext: null,
        historyPurgedAt: expect.any(Date),
        attemptProofRegistered: true,
      });
      expect(
        await db.emailDispatchAttempt.count({
          where: { dispatchId: queued.logId },
        }),
      ).toBe(0);
      expect(await (await call()).json()).toMatchObject({
        logId: queued.logId,
        status: "DELIVERED",
        deliveryConfirmed: true,
      });
      expect(mail.wire).toHaveLength(1);
      expect(await db.emailDispatch.count({ where: scope })).toBe(1);
    });
    it("holds conflicting delivery evidence without reporting delivery or creating a resend", async () => {
      const queued = await (await call()).json();
      await mail.runtime.journal.dispatch(
        { kind: "TENANT", organizationId: f.organizationId },
        queued.logId,
        mail.runtime.transport!,
      );
      await expect(
        delivered(queued.logId, "wrong@example.invalid"),
      ).rejects.toMatchObject({ code: "EMAIL_RECEIPT_CORRELATION_CONFLICT" });
      const replay = await call();
      expect(replay.status).toBe(409);
      expect(await replay.json()).toMatchObject({
        code: "TUITION_RECEIPT_DELIVERY_REVIEW_REQUIRED",
      });
      expect(mail.wire).toHaveLength(1);
      expect(await db.emailDispatch.count({ where: scope })).toBe(1);
    });
    it("acknowledges an actual partial payment without claiming that the pending invoice was fully settled", async () => {
      await db.invoice.update({
        where: { id: invoiceId },
        data: { status: "PENDING", amount: "20000" },
      });
      const response = await call();
      expect(response.status).toBe(202);
      const result = await response.json();
      await mail.runtime.journal.dispatch(
        { kind: "TENANT", organizationId: f.organizationId },
        result.logId,
        mail.runtime.transport!,
      );
      expect(mail.wire[0]!.body.text).toContain("12345.6700 USD");
      expect(mail.wire[0]!.body.text).toContain(
        "không thay thế hóa đơn thuế hoặc xác nhận toàn bộ công nợ",
      );
      expect(
        (await db.invoice.findUniqueOrThrow({ where: { id: invoiceId } }))
          .status,
      ).toBe("PENDING");
    });
    it("holds new receipt creation while a refund is requested instead of sending a misleading new acknowledgement", async () => {
      await db.refund.create({
        data: {
          ...scope,
          paymentId,
          amount: "10",
          currency: "USD",
          status: "REQUESTED",
          provider: "MANUAL",
          idempotencyKey: randomUUID(),
        },
      });
      const response = await call();
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({
        code: "TUITION_RECEIPT_REFUND_REVIEW_REQUIRED",
      });
      expect(await db.emailDispatch.count({ where: scope })).toBe(0);
      expect(mail.wire).toHaveLength(0);
    });
    it("retains an inconsistent historic amount for reconciliation instead of emailing a rounded or invalid payment receipt", async () => {
      await db.payment.deleteMany({ where: scope });
      await db.payment.create({
        data: {
          ...scope,
          invoiceId,
          provider: "MANUAL",
          externalTransactionId: randomUUID(),
          amount: "1.0001",
          receivedAt: new Date(),
        },
      });
      const response = await call();
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({
        code: "TUITION_RECEIPT_CURRENCY_PRECISION_INVALID",
      });
      expect(await db.emailDispatch.count({ where: scope })).toBe(0);
      expect(
        (await db.payment.findFirstOrThrow({ where: scope })).amount.toFixed(4),
      ).toBe("1.0001");
      expect(mail.wire).toHaveLength(0);
    });
    it("does not treat attendance, another purchase or a PAID flag without a Payment as receipt evidence", async () => {
      await db.payment.deleteMany({ where: scope });
      expect((await call()).status).toBe(409);
      await db.invoice.update({
        where: { id: invoiceId },
        data: { sourceType: "MANUAL", sourceId: "another-purchase" },
      });
      expect((await call()).status).toBe(409);
      expect(await db.emailDispatch.count({ where: scope })).toBe(0);
      expect(mail.wire).toHaveLength(0);
    });
    it("rejects ambiguous invoice ownership and a canonical key bound to another enrollment", async () => {
      const original = await db.invoice.findUniqueOrThrow({
        where: { id: invoiceId },
      });
      const { id: originalId, ...copy } = original;
      expect(originalId).toBe(invoiceId);
      const duplicate = await db.invoice.create({
        data: {
          ...copy,
          sourceKey: `enrollment:${enrollmentId}`,
          paymentCode: `STV${randomUUID()}`,
        },
      });
      expect((await call()).status).toBe(409);
      await db.invoice.delete({ where: { id: duplicate.id } });
      await db.invoice.update({
        where: { id: invoiceId },
        data: { sourceId: "another-enrollment" },
      });
      expect((await call()).status).toBe(409);
      expect(await db.emailDispatch.count({ where: scope })).toBe(0);
    });
    it("requires a valid payer email, never a phone or a participant fallback", async () => {
      await db.customerProfile.update({
        where: { id: f.customerId },
        data: { email: null, phone: "0901234567" },
      });
      const response = await call();
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({
        code: "TUITION_RECEIPT_EMAIL_REQUIRED",
      });
      expect(await db.emailDispatch.count({ where: scope })).toBe(0);
    });
    it("rejects revoked grants, foreign tenants, absent sessions and an untrusted origin without queuing", async () => {
      expect((await call({ org: foreign.state.organizationId })).status).toBe(
        403,
      );
      expect((await call({ cookie: "" })).status).toBe(401);
      expect(
        (await call({ origin: "https://attacker.example.invalid" })).status,
      ).toBe(403);
      await permissions(["class.read", "finance.read"]);
      expect((await call()).status).toBe(403);
      expect(await db.emailDispatch.count({ where: scope })).toBe(0);
    });
    it("rolls back the email command when the business audit cannot commit", async () => {
      await owner.$executeRawUnsafe(
        `CREATE FUNCTION ${fault}() RETURNS trigger LANGUAGE plpgsql AS $body$ BEGIN IF NEW."organizationId"='${f.organizationId}' AND NEW.action='TUITION_RECEIPT_QUEUED' THEN RAISE EXCEPTION 'tuition_receipt_audit_fault'; END IF; RETURN NEW; END $body$`,
      );
      await owner.$executeRawUnsafe(
        `CREATE TRIGGER ${fault} BEFORE INSERT ON audit_logs_business FOR EACH ROW EXECUTE FUNCTION ${fault}()`,
      );
      try {
        expect((await call()).status).toBe(500);
        expect(await db.emailDispatch.count({ where: scope })).toBe(0);
        expect(await db.auditLogBusiness.count({ where: scope })).toBe(0);
        expect(mail.wire).toHaveLength(0);
      } finally {
        await dropFault();
      }
    });
    it("reports missing email configuration as unavailable without false success or persisted commands", async () => {
      const response = await call({
        handler: createTuitionReceiptRoute(() => {
          throw new EmailJournalError("EMAIL_PAYLOAD_KEY_REQUIRED");
        }),
      });
      expect(response.status).toBe(503);
      expect(await response.json()).toMatchObject({
        code: "EMAIL_PAYLOAD_KEY_REQUIRED",
      });
      expect(await db.emailDispatch.count({ where: scope })).toBe(0);
    });
    it("does not resend an ambiguous provider result; retained command identity survives contact and key changes", async () => {
      const queued = await (await call()).json();
      mail.setMode("drop");
      await mail.runtime.journal.dispatch(
        { kind: "TENANT", organizationId: f.organizationId },
        queued.logId,
        mail.runtime.transport!,
      );
      expect(await (await call()).json()).toMatchObject({
        logId: queued.logId,
        status: "UNKNOWN",
        deliveryConfirmed: false,
      });
      expect(mail.wire).toHaveLength(1);
      await db.customerProfile.update({
        where: { id: f.customerId },
        data: { email: "changed@example.invalid" },
      });
      const noKeys = createTuitionReceiptRoute(() => {
        throw new EmailJournalError("EMAIL_PAYLOAD_KEY_REQUIRED");
      });
      expect(await (await call({ handler: noKeys })).json()).toMatchObject({
        logId: queued.logId,
        status: "UNKNOWN",
      });
      expect(mail.wire).toHaveLength(1);
      expect(await db.emailDispatch.count({ where: scope })).toBe(1);
      expect(await db.auditLogBusiness.count({ where: scope })).toBe(1);
    });
  },
);
