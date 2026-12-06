import { afterAll, beforeAll, describe, expect } from "vitest";
import { Prisma, PrismaClient, withTenantContext } from "@stuvin/db";
import { drainedTest } from "./helpers/drained-test";

const isolatedDatabase = (() => {
  try {
    const admin = new URL(process.env.DATABASE_URL ?? "");
    const app = new URL(process.env.APP_DATABASE_URL ?? "");
    return (
      [admin, app].every(
        (url) =>
          ["127.0.0.1", "localhost"].includes(url.hostname) &&
          /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname),
      ) &&
      admin.pathname === app.pathname &&
      app.username === "stuvin_app"
    );
  } catch {
    return false;
  }
})();

describe.skipIf(!isolatedDatabase)(
  "Tuition ledger PostgreSQL lifecycle and tenant isolation",
  () => {
    const { it, track, drain } = drainedTest();
    const admin = new PrismaClient({
      datasources: { db: { url: process.env.DATABASE_URL ?? "" } },
    });
    const app = new PrismaClient({
      datasources: { db: { url: process.env.APP_DATABASE_URL ?? "" } },
    });
    const nonce = `${process.pid}_${Date.now()}`;
    const orgA = `tuition_gate_a_${nonce}`;
    const orgB = `tuition_gate_b_${nonce}`;
    let ledgerAId = "";
    let ledgerBId = "";

    beforeAll(
      () =>
        track(
          (async () => {
            await admin.organization.createMany({
              data: [
                { id: orgA, slug: orgA, name: "Tuition Gate A" },
                { id: orgB, slug: orgB, name: "Tuition Gate B" },
              ],
            });
            ledgerAId = (
              await admin.tuitionLedger.create({
                data: {
                  organizationId: orgA,
                  name: "Kids Movement 2026",
                  status: "ACTIVE",
                  currency: "VND",
                  totalTuitionPriceCap: new Prisma.Decimal("6000000"),
                  registrationFeePerChild: new Prisma.Decimal("200000"),
                  maxRegistrationFeePerParent: new Prisma.Decimal("400000"),
                  registrationFeeTiming: "AT_FIRST_INSTALLMENT",
                  installments: {
                    create: [1, 2, 3].map((number) => ({
                      installmentNumber: number,
                      dueAt: new Date(Date.UTC(2026, 9 + number, 28, 6, 26)),
                      amount: new Prisma.Decimal("2000000"),
                    })),
                  },
                  discounts: {
                    create: {
                      category: "NUMBER_OF_CHILDREN",
                      minValue: new Prisma.Decimal(3),
                      discountType: "PERCENTAGE",
                      discountValue: new Prisma.Decimal(20),
                    },
                  },
                },
              })
            ).id;
            ledgerBId = (
              await admin.tuitionLedger.create({
                data: {
                  organizationId: orgB,
                  name: "Private tuition B",
                  currency: "VND",
                },
              })
            ).id;
          })(),
        ),
      30_000,
    );

    afterAll(async () => {
      await drain();
      try {
        if (!isolatedDatabase)
          throw new Error(
            "Refusing tuition fixture cleanup outside the isolated local clone",
          );
        await admin.tuitionLedgerDiscount.deleteMany({
          where: { organizationId: { in: [orgA, orgB] } },
        });
        await admin.tuitionLedgerInstallment.deleteMany({
          where: { organizationId: { in: [orgA, orgB] } },
        });
        await admin.tuitionLedger.deleteMany({
          where: { organizationId: { in: [orgA, orgB] } },
        });
        await admin.organization.deleteMany({
          where: { id: { in: [orgA, orgB] } },
        });
      } finally {
        await Promise.all([admin.$disconnect(), app.$disconnect()]);
      }
    }, 30_000);

    it("persists tuition, three installments, and sibling discount with exact decimal values", async () => {
      const ledger = await withTenantContext(
        orgA,
        (tx) =>
          tx.tuitionLedger.findUnique({
            where: { id: ledgerAId },
            include: {
              installments: { orderBy: { installmentNumber: "asc" } },
              discounts: true,
            },
          }),
        app,
      );
      expect(ledger?.name).toBe("Kids Movement 2026");
      expect(
        ledger?.installments.map((item) => item.installmentNumber),
      ).toEqual([1, 2, 3]);
      expect(ledger?.discounts).toHaveLength(1);
      expect(ledger?.discounts[0]?.category).toBe("NUMBER_OF_CHILDREN");
      expect(ledger?.discounts[0]?.discountValue.toString()).toBe("20");
      expect(ledger?.totalTuitionPriceCap?.toString()).toBe("6000000");
      expect(ledger?.registrationFeePerChild?.toString()).toBe("200000");
    });

    it("hides tuition data without context and from another studio", async () => {
      expect(
        await app.tuitionLedger.findUnique({ where: { id: ledgerAId } }),
      ).toBeNull();
      expect(
        await withTenantContext(
          orgA,
          (tx) => tx.tuitionLedger.findUnique({ where: { id: ledgerBId } }),
          app,
        ),
      ).toBeNull();
      expect(
        await withTenantContext(
          orgB,
          (tx) => tx.tuitionLedger.findUnique({ where: { id: ledgerBId } }),
          app,
        ),
      ).not.toBeNull();
    });

    it("creates a ledger, installments, and discount atomically inside tenant context", async () => {
      const created = await withTenantContext(
        orgA,
        async (tx) =>
          tx.tuitionLedger.create({
            data: {
              organizationId: orgA,
              name: "Barre Teacher Training 2026",
              totalTuitionPriceCap: new Prisma.Decimal("18000000"),
              registrationFeePerChild: new Prisma.Decimal("300000"),
              maxRegistrationFeePerParent: new Prisma.Decimal("600000"),
              registrationFeeTiming: "AT_CHECKOUT",
              currency: "VND",
              installments: {
                create: [
                  {
                    installmentNumber: 1,
                    dueAt: new Date("2026-11-01T08:00:00Z"),
                    amount: new Prisma.Decimal("10000000"),
                  },
                  {
                    installmentNumber: 2,
                    dueAt: new Date("2026-12-01T08:00:00Z"),
                    amount: new Prisma.Decimal("8000000"),
                  },
                ],
              },
              discounts: {
                create: {
                  category: "NUMBER_OF_BOOKINGS",
                  minValue: new Prisma.Decimal(2),
                  discountType: "PERCENTAGE",
                  discountValue: new Prisma.Decimal(15),
                },
              },
            },
            include: { installments: true, discounts: true },
          }),
        app,
      );
      expect(created.installments).toHaveLength(2);
      expect(created.discounts).toHaveLength(1);
      expect(created.totalTuitionPriceCap?.toString()).toBe("18000000");
      expect(created.registrationFeeTiming).toBe("AT_CHECKOUT");
    });

    it("persists soft deletion and hides deleted ledgers from active reads", async () => {
      await withTenantContext(
        orgA,
        (tx) =>
          tx.tuitionLedger.update({
            where: { id: ledgerAId },
            data: { deletedAt: new Date() },
          }),
        app,
      );
      const active = await withTenantContext(
        orgA,
        (tx) =>
          tx.tuitionLedger.findFirst({
            where: { id: ledgerAId, deletedAt: null },
          }),
        app,
      );
      expect(active).toBeNull();
      expect(
        (await admin.tuitionLedger.findUnique({ where: { id: ledgerAId } }))
          ?.deletedAt,
      ).not.toBeNull();
    });

    it("rejects a forged cross-tenant ledger creation", async () => {
      await expect(
        withTenantContext(
          orgA,
          (tx) =>
            tx.tuitionLedger.create({
              data: {
                organizationId: orgB,
                name: "Forged tuition",
                currency: "VND",
              },
            }),
          app,
        ),
      ).rejects.toThrow();
      expect(
        await admin.tuitionLedger.count({
          where: { organizationId: orgB, name: "Forged tuition" },
        }),
      ).toBe(0);
    });
  },
);
