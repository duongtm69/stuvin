import { randomUUID } from "node:crypto";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import { createTenantDb } from "@stuvin/db";
import { InvoiceRepository } from "../src/finance.repository.ts";
import {
  isolatedMemberDatabase,
  memberTestClients,
} from "./helpers/isolated-member-db.ts";

describe.skipIf(!isolatedMemberDatabase)(
  "Entitlement Activation & Deterministic Credit Grant Idempotency (R0-10), real PostgreSQL app role",
  () => {
    const { admin, app } = memberTestClients();
    const organizationId = `fin_activation_fixture_${randomUUID().replaceAll("-", "")}`;
    const otherOrganizationId = `${organizationId}_other`;
    const scope = { organizationId };
    let customerId = "",
      offeringId = "";
    const pending = new Set<Promise<unknown>>();
    let setup: Promise<void> | undefined;
    const drain = async () => {
      while (pending.size) await Promise.allSettled([...pending]);
    };
    function check(name: string, body: () => Promise<void>) {
      it(name, async () => {
        const operation = Promise.resolve().then(body);
        pending.add(operation);
        try {
          await operation;
        } finally {
          pending.delete(operation);
        }
      });
    }
    async function clearFacts() {
      await admin.creditLedgerEntry.deleteMany({ where: scope });
      await admin.entitlement.deleteMany({ where: scope });
      await admin.paymentTransaction.deleteMany({ where: scope });
      await admin.payment.deleteMany({ where: scope });
      await admin.invoice.deleteMany({ where: scope });
      await admin.outboxEvent.deleteMany({ where: scope });
    }
    beforeAll(() => {
      setup = (async () => {
        expect(await app.$queryRaw`SELECT current_user`).toEqual([
          { current_user: "stuvin_app" },
        ]);
        await admin.organization.create({
          data: {
            id: organizationId,
            slug: organizationId,
            name: "STUVIN Entitlement Settlement Fixture",
          },
        });
        await admin.organization.create({
          data: {
            id: otherOrganizationId,
            slug: otherOrganizationId,
            name: "STUVIN Other Settlement Fixture",
          },
        });
        customerId = (
          await admin.customerProfile.create({
            data: { organizationId, fullName: "STUVIN Settlement Customer" },
          })
        ).id;
        offeringId = (
          await admin.offering.create({
            data: {
              organizationId,
              name: "STUVIN Credit Purchase",
              type: "CREDIT_PACK",
              status: "ACTIVE",
            },
          })
        ).id;
      })();
      return setup;
    });
    beforeEach(async () => {
      await drain();
      await clearFacts();
    });
    afterEach(drain);
    afterAll(async () => {
      await setup?.catch(() => undefined);
      await drain();
      await clearFacts();
      await admin.customerProfile.deleteMany({ where: scope });
      await admin.offering.deleteMany({ where: scope });
      await admin.organization.deleteMany({ where: { id: organizationId } });
      await admin.organization.deleteMany({
        where: { id: otherOrganizationId },
      });
      await app.$disconnect();
      await admin.$disconnect();
    });
    async function purchase(credits: number, amount: string) {
      const invoice = await admin.invoice.create({
        data: {
          organizationId,
          customerProfileId: customerId,
          sourceType: "PACKAGE",
          sourceId: offeringId,
          sourceKey: `entitlement-fixture:${randomUUID()}`,
          amount,
          currency: "VND",
          description: "STUVIN Explicit Isolated Purchase",
          pricingSourceType: "OFFERING",
          pricingSourceId: offeringId,
          paymentCode: `STV${randomUUID()}`,
          status: "PENDING",
        },
      });
      const entitlement = await admin.entitlement.create({
        data: {
          organizationId,
          customerId,
          offeringId,
          invoiceId: invoice.id,
          initialCredits: credits,
          remainingCredits: 0,
          status: "PENDING",
        },
      });
      return { invoice, entitlement };
    }
    check(
      "atomically creates CreditLedgerEntry with deterministic key when activating entitlement on payment",
      async () => {
        const { invoice, entitlement } = await purchase(10, "1000000");
        const result = await new InvoiceRepository(
          createTenantDb(organizationId, app),
        ).confirmPaymentAtomic(invoice.id, {
          organizationId,
          amount: invoice.amount.toString(),
          provider: "MANUAL",
          externalTransactionId: `manual-settlement-fixture:${randomUUID()}`,
          receivedAt: new Date(),
        });
        expect(result).not.toBeNull();
        const [stored, grants] = await Promise.all([
          admin.entitlement.findUniqueOrThrow({
            where: { id: entitlement.id },
          }),
          admin.creditLedgerEntry.findMany({ where: scope }),
        ]);
        expect(stored).toMatchObject({
          status: "ACTIVE",
          remainingCredits: 10,
        });
        expect(grants).toHaveLength(1);
        expect(grants[0]).toMatchObject({
          organizationId,
          customerId,
          entitlementId: entitlement.id,
          type: "CREDIT_GRANTED",
          amount: 10,
          balanceAfter: 10,
          sourceType: "INVOICE_SETTLEMENT",
          sourceId: invoice.id,
          idempotencyKey: `cle:init:${invoice.id}:${entitlement.id}`,
        });
      },
    );
    check(
      "Stress Test: 50 concurrent attempts of the same paid settlement produce exactly 1 CreditLedgerEntry, 1 entitlement activation, and 0 duplicate grants",
      async () => {
        const { invoice, entitlement } = await purchase(20, "2000000");
        const externalTransactionId = `manual-settlement-fixture:${randomUUID()}`,
          receivedAt = new Date();
        const settled = await Promise.allSettled(
          Array.from({ length: 50 }, () =>
            new InvoiceRepository(
              createTenantDb(organizationId, app),
            ).confirmPaymentAtomic(invoice.id, {
              organizationId,
              amount: invoice.amount.toString(),
              provider: "MANUAL",
              externalTransactionId,
              receivedAt,
            }),
          ),
        );
        const rejected = settled.find((result) => result.status === "rejected");
        if (rejected?.status === "rejected") throw rejected.reason;
        const results = settled.flatMap((result) =>
          result.status === "fulfilled" ? [result.value] : [],
        );
        expect(results.filter((result) => result !== null)).toHaveLength(1);
        expect(results.filter((result) => result === null)).toHaveLength(49);
        const [stored, grants, payments, transactions, events, activeCount] =
          await Promise.all([
            admin.entitlement.findUniqueOrThrow({
              where: { id: entitlement.id },
            }),
            admin.creditLedgerEntry.findMany({ where: scope }),
            admin.payment.count({ where: scope }),
            admin.paymentTransaction.count({ where: scope }),
            admin.outboxEvent.count({ where: scope }),
            admin.entitlement.count({ where: { ...scope, status: "ACTIVE" } }),
          ]);
        expect(stored).toMatchObject({
          status: "ACTIVE",
          remainingCredits: 20,
        });
        expect(activeCount).toBe(1);
        expect(payments).toBe(1);
        expect(transactions).toBe(1);
        expect(events).toBe(1);
        expect(grants).toHaveLength(1);
        expect(grants[0]).toMatchObject({
          type: "CREDIT_GRANTED",
          amount: 20,
          balanceAfter: 20,
          idempotencyKey: `cle:init:${invoice.id}:${entitlement.id}`,
        });
        expect(grants[0]!.idempotencyKey).not.toMatch(/\d{13}/);
        expect(grants[0]!.idempotencyKey).not.toMatch(/Math\.random/);
        expect(grants[0]!.idempotencyKey).toMatch(
          /^cle:init:[a-zA-Z0-9_-]+:[a-zA-Z0-9_-]+$/,
        );
      },
    );
    check(
      "does not join a misbound tenant client to a valid settlement with identical payment facts",
      async () => {
        const { invoice } = await purchase(20, "2000000");
        const facts = {
          organizationId,
          amount: invoice.amount.toString(),
          provider: "MANUAL" as const,
          externalTransactionId: `manual-settlement-fixture:${randomUUID()}`,
          receivedAt: new Date(),
        };
        const settled = await Promise.allSettled([
          new InvoiceRepository(
            createTenantDb(otherOrganizationId, app),
          ).confirmPaymentAtomic(invoice.id, facts),
          new InvoiceRepository(
            createTenantDb(organizationId, app),
          ).confirmPaymentAtomic(invoice.id, facts),
        ]);
        const rejected = settled.find((result) => result.status === "rejected");
        if (rejected?.status === "rejected") throw rejected.reason;
        expect(settled[0]).toMatchObject({ status: "fulfilled", value: null });
        expect(settled[1]).toMatchObject({
          status: "fulfilled",
          value: { invoice: { status: "PAID", organizationId } },
        });
        expect(await admin.creditLedgerEntry.count({ where: scope })).toBe(1);
        expect(await admin.payment.count({ where: scope })).toBe(1);
      },
    );
    check(
      "keeps database idempotency across independent app/admin connections and sequential replay after in-flight coordination ends",
      async () => {
        const { invoice, entitlement } = await purchase(20, "2000000");
        const appRepo = new InvoiceRepository(
          createTenantDb(organizationId, app),
        );
        const adminRepo = new InvoiceRepository(
          createTenantDb(organizationId, admin),
        );
        const facts = {
          organizationId,
          amount: invoice.amount.toString(),
          provider: "MANUAL" as const,
          externalTransactionId: `manual-settlement-fixture:${randomUUID()}`,
          receivedAt: new Date(),
        };
        const settled = await Promise.allSettled([
          appRepo.confirmPaymentAtomic(invoice.id, facts),
          adminRepo.confirmPaymentAtomic(invoice.id, facts),
        ]);
        const rejected = settled.find((result) => result.status === "rejected");
        if (rejected?.status === "rejected") throw rejected.reason;
        const results = settled.flatMap((result) =>
          result.status === "fulfilled" ? [result.value] : [],
        );
        expect(results.filter((result) => result !== null)).toHaveLength(1);
        expect(results.filter((result) => result === null)).toHaveLength(1);
        expect(
          await appRepo.confirmPaymentAtomic(invoice.id, facts),
        ).toBeNull();
        const [stored, grants, payments, events] = await Promise.all([
          admin.entitlement.findUniqueOrThrow({
            where: { id: entitlement.id },
          }),
          admin.creditLedgerEntry.count({ where: scope }),
          admin.payment.count({ where: scope }),
          admin.outboxEvent.count({ where: scope }),
        ]);
        expect(stored).toMatchObject({
          status: "ACTIVE",
          remainingCredits: 20,
        });
        expect(grants).toBe(1);
        expect(payments).toBe(1);
        expect(events).toBe(1);
      },
    );
  },
);
