import type {
  TenantPrismaClient,
  InstallmentStatus,
  PaymentPlanStatus,
} from "@stuvin/db";
import { Prisma } from "@stuvin/db";
import type { TenantContext } from "./finance.types.ts";
import type {
  AllocatePaymentInput,
  AllocationResult,
  AllocationResultItem,
  ProcessPaymentPlanRefundInput,
} from "./payment-plan.types.ts";
import { TuitionLedgerRepository } from "./tuition-ledger.repository.ts";
import { getCurrencyDecimals } from "./money.ts";

export class AllocationError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(message: string) {
    super(message);
    this.name = "AllocationError";
    this.code = message.split(":")[0]!;
    this.status = this.code.endsWith("NOT_FOUND")
      ? 404
      : ["INVALID_AMOUNT", "INVALID_REFUND_AMOUNT"].includes(this.code)
        ? 400
        : 409;
  }
}
export class AllocationService {
  constructor(private readonly db: TenantPrismaClient | Prisma.TransactionClient) {}

  private transaction<T>(run: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return '$transaction' in this.db ? this.db.$transaction(tx => run(tx as unknown as Prisma.TransactionClient)) : run(this.db)
  }

  async allocatePayment(
    ctx: TenantContext,
    input: AllocatePaymentInput,
  ): Promise<AllocationResult> {
    return this.transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.current_organization_id', ${ctx.organizationId}, true)`;
      const payment = await tx.payment.findFirst({
        where: {
          id: input.paymentId,
          organizationId: ctx.organizationId,
        },
        include: {
          invoice: {
            include: {
              paymentPlan: {
                include: {
                  installments: {
                    orderBy: { installmentNumber: "asc" },
                  },
                },
              },
            },
          },
        },
      });

      if (!payment) {
        throw new AllocationError(
          "PAYMENT_NOT_FOUND: Payment does not exist in this organization",
        );
      }

      let plan = payment.invoice?.paymentPlan;
      if (!plan && input.planId) {
        plan = await tx.paymentPlan.findFirst({
          where: { id: input.planId, organizationId: ctx.organizationId },
          include: {
            installments: {
              orderBy: { installmentNumber: "asc" },
            },
          },
        });
      }

      if (!plan) {
        throw new AllocationError(
          "PAYMENT_PLAN_NOT_FOUND: No payment plan associated with payment or invoice",
        );
      }

      if (plan.status !== "ACTIVE") {
        throw new AllocationError(
          `INVALID_PLAN_STATUS: Cannot allocate payment to plan in ${plan.status} status`,
        );
      }

      const amountToAllocate = new Prisma.Decimal(input.amount);
      if (
        !amountToAllocate.isFinite() ||
        amountToAllocate.lte(0) ||
        amountToAllocate.decimalPlaces() > 4
      ) {
        throw new AllocationError(
          "INVALID_AMOUNT: Allocation amount must be positive",
        );
      }

      // All tuition collectors serialize the invoice before changing its installment balances.
      await tx.$queryRaw`SELECT id FROM invoices WHERE id=${plan!.invoiceId} AND "organizationId"=${ctx.organizationId} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM payments WHERE id=${payment.id} AND "organizationId"=${ctx.organizationId} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM payment_plans WHERE id=${plan!.id} AND "organizationId"=${ctx.organizationId} FOR UPDATE`;
      await tx.$queryRaw`SELECT id FROM payment_plan_installments WHERE "planId"=${plan!.id} AND "organizationId"=${ctx.organizationId} ORDER BY id FOR UPDATE`;
      const currentPayment = await tx.payment.findFirstOrThrow({
        where: { id: payment.id, organizationId: ctx.organizationId },
        include: { allocations: true, refunds: true },
      });
      const currentPlan = await tx.paymentPlan.findFirstOrThrow({
        where: { id: plan!.id, organizationId: ctx.organizationId },
      });
      const targetInvoice = await tx.invoice.findFirstOrThrow({
        where: {
          id: currentPlan.invoiceId,
          organizationId: ctx.organizationId,
        },
      });
      if (
        amountToAllocate.decimalPlaces() >
        getCurrencyDecimals(targetInvoice.currency)
      )
        throw new AllocationError(
          "INVALID_AMOUNT: Amount exceeds currency precision",
        );
      if (
        targetInvoice.status !== "PENDING" ||
        (input.invoiceId && input.invoiceId !== targetInvoice.id)
      )
        throw new AllocationError(
          "ALLOCATION_INVOICE_NOT_PAYABLE: Invoice no longer supports allocation",
        );
      if (
        !payment.invoice ||
        payment.invoice.currency !== targetInvoice.currency ||
        (payment.invoiceId !== targetInvoice.id &&
          (!payment.invoice.customerProfileId ||
            payment.invoice.customerProfileId !==
              targetInvoice.customerProfileId))
      )
        throw new AllocationError(
          "ALLOCATION_CURRENCY_OR_PAYER_UNPROVEN: Cannot allocate across unverified currency or payer",
        );
      if (
        currentPlan.status !== "ACTIVE" ||
        currentPayment.status !== "COMPLETED" ||
        currentPayment.refunds.some((r) => r.status !== "FAILED")
      )
        throw new AllocationError(
          "ALLOCATION_REVIEW_REQUIRED: Plan or payment no longer supports allocation",
        );
      const available = currentPayment.amount.minus(
        currentPayment.allocations.reduce(
          (sum, row) => sum.add(row.amount),
          new Prisma.Decimal(0),
        ),
      );
      if (new Prisma.Decimal(amountToAllocate).gt(available))
        throw new AllocationError(
          "PAYMENT_ALLOCATION_EXCEEDS_AVAILABLE: This payment has already been allocated",
        );
      if (input.planId && input.planId !== currentPlan.id)
        throw new AllocationError(
          "PAYMENT_PLAN_MISMATCH: Requested plan does not own this payment",
        );
      const ledgerRepo = new TuitionLedgerRepository(tx as unknown as ConstructorParameters<typeof TuitionLedgerRepository>[0]);

      // Fetch fresh installments under lock/transaction
      const installments = await tx.paymentPlanInstallment.findMany({
        where: { planId: plan!.id, organizationId: ctx.organizationId },
        orderBy: { installmentNumber: "asc" },
      });
      if (
        input.targetInstallmentId &&
        !installments.some((row) => row.id === input.targetInstallmentId)
      )
        throw new AllocationError(
          "INSTALLMENT_NOT_FOUND: Target installment does not belong to this plan",
        );

      // Sort installments for Waterfall Allocation:
      // 1. Target installment (if specified)
      // 2. OVERDUE (by dueAt ASC)
      // 3. DUE / UPCOMING / PARTIALLY_PAID (by dueAt ASC)
      // 4. PENDING (by installmentNumber ASC)
      const sortedInstallments = [...installments].sort((a, b) => {
        if (input.targetInstallmentId) {
          if (a.id === input.targetInstallmentId) return -1;
          if (b.id === input.targetInstallmentId) return 1;
        }

        const priorityOrder: Record<InstallmentStatus, number> = {
          OVERDUE: 1,
          DUE: 2,
          PARTIALLY_PAID: 3,
          UPCOMING: 4,
          PENDING: 5,
          PAID: 6,
          WAIVED: 7,
          CANCELLED: 8,
        };

        const prioA = priorityOrder[a.status] || 99;
        const prioB = priorityOrder[b.status] || 99;

        if (prioA !== prioB) {
          return prioA - prioB;
        }

        return a.dueAt.getTime() - b.dueAt.getTime();
      });

      let remainingMoney = amountToAllocate;
      const allocationItems: AllocationResultItem[] = [];
      const now = new Date();

      for (const inst of sortedInstallments) {
        if (remainingMoney.lte(0)) break;
        if (
          inst.status === "PAID" ||
          inst.status === "WAIVED" ||
          inst.status === "CANCELLED"
        ) {
          continue;
        }

        const instRemaining = inst.remainingAmount;
        if (instRemaining.lte(0)) continue;

        const allocAmount = Prisma.Decimal.min(remainingMoney, instRemaining);
        const newRemaining = instRemaining.minus(allocAmount);
        const newStatus: InstallmentStatus = newRemaining.eq(0)
          ? "PAID"
          : "PARTIALLY_PAID";
        const paidAt = newRemaining.eq(0) ? now : null;

        const idempotencyKey = input.idempotencyKeyPrefix
          ? `${input.idempotencyKeyPrefix}:${inst.id}`
          : `alloc:${payment.id}:${inst.id}:${Date.now()}`;

        // Create PaymentAllocation
        await tx.paymentAllocation.create({
          data: {
            organizationId: ctx.organizationId,
            paymentId: payment.id,
            invoiceId: plan!.invoiceId,
            installmentId: inst.id,
            amount: new Prisma.Decimal(allocAmount),
            idempotencyKey,
            allocatedAt: now,
          },
        });

        // Create TuitionLedgerEntry (CREDIT_PAYMENT)
        await ledgerRepo.appendEntry({
          organizationId: ctx.organizationId,
          customerProfileId: payment.invoice?.customerProfileId ?? null,
          invoiceId: plan!.invoiceId,
          installmentId: inst.id,
          paymentId: payment.id,
          type: "CREDIT_PAYMENT",
          amount: allocAmount.negated(),
          balanceAfter: newRemaining,
          sourceType: "PAYMENT_ALLOCATION",
          sourceId: payment.id,
          idempotencyKey: `ledger_${idempotencyKey}`,
        });

        // Update installment
        await tx.paymentPlanInstallment.update({
          where: { id: inst.id },
          data: {
            remainingAmount: new Prisma.Decimal(newRemaining),
            status: newStatus,
            paidAt: paidAt ?? inst.paidAt,
            version: { increment: 1 },
          },
        });

        allocationItems.push({
          installmentId: inst.id,
          installmentNumber: inst.installmentNumber,
          allocatedAmount: allocAmount.toNumber(),
          remainingAmount: newRemaining.toNumber(),
          status: newStatus,
        });

        remainingMoney = remainingMoney.minus(allocAmount);
      }

      // Check if all installments are completed
      const allUpdatedInstallments = await tx.paymentPlanInstallment.findMany({
        where: { planId: plan!.id, organizationId: ctx.organizationId },
      });

      const isPlanCompleted = allUpdatedInstallments.every(
        (i) =>
          i.status === "PAID" ||
          i.status === "WAIVED" ||
          i.status === "CANCELLED",
      );

      let updatedPlanStatus: PaymentPlanStatus = plan!.status;
      let invoiceStatus: import("@stuvin/db").InvoiceStatus =
        targetInvoice.status;

      if (isPlanCompleted) {
        updatedPlanStatus = "COMPLETED";
        await tx.paymentPlan.update({
          where: { id: plan!.id },
          data: {
            status: "COMPLETED",
            version: { increment: 1 },
          },
        });

        if (plan!.invoiceId) {
          invoiceStatus = "PAID";
          await tx.invoice.update({
            where: { id: plan!.invoiceId },
            data: {
              status: "PAID",
              paidAt: now,
            },
          });
        }

        await tx.outboxEvent.create({
          data: {
            organizationId: ctx.organizationId,
            eventType: "billing.payment_plan_completed",
            idempotencyKey: `evt_pp_completed_${plan!.id}`,
            payload: {
              planId: plan!.id,
              invoiceId: plan!.invoiceId,
              totalAmount: plan!.totalAmount.toFixed(4),
            },
          },
        });
      }

      if (!isPlanCompleted && remainingMoney.lt(amountToAllocate)) {
        const updated = await tx.paymentPlan.updateMany({ where: { id: currentPlan.id, organizationId: ctx.organizationId, version: currentPlan.version, status: 'ACTIVE' },data: { version: { increment: 1 } } });
        if (updated.count !== 1) throw new AllocationError("ALLOCATION_REVIEW_REQUIRED: Plan changed during allocation");
      }

      return {
        success: true,
        totalAllocated: amountToAllocate.minus(remainingMoney).toNumber(),
        unallocatedAmount: remainingMoney.toNumber(),
        totalAllocatedDecimal: amountToAllocate
          .minus(remainingMoney)
          .toFixed(4),
        unallocatedAmountDecimal: remainingMoney.toFixed(4),
        items: allocationItems,
        planStatus: updatedPlanStatus,
        invoiceStatus,
      };
    });
  }

  /** @deprecated A money refund requires settlement evidence and a separate obligation decision. */
  async processPaymentRefund(
    ctx: TenantContext,
    input: ProcessPaymentPlanRefundInput,
  ): Promise<never> {
    void ctx; void input;
    throw new AllocationError(
      "REFUND_COMMAND_REQUIRED: Cần bằng chứng hoàn tiền và quyết định nghĩa vụ học phí riêng trước khi đảo phân bổ",
    );
  }
}
