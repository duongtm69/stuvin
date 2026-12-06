import type {
  PlatformInvoice,
  PlatformPayment,
  PlatformSubscription,
  Prisma,
} from "@stuvin/db";

/** Compatibility for legacy unit fixtures only. SQL, locks and races are certified by the real-db suite. */
export function platformSettlementUnitAdapter(
  fixtures: {
    invoice(id: string): PlatformInvoice | undefined;
    subscription(id: string): PlatformSubscription | undefined;
    payments(): PlatformPayment[];
    savePayment(payment: PlatformPayment): void;
  },
  Decimal: typeof Prisma.Decimal,
) {
  let tail: Promise<unknown> = Promise.resolve();
  const queryRaw = async (
    parts: TemplateStringsArray,
    ...values: unknown[]
  ) => {
    const sql = parts.join("?").trim();
    if (sql.startsWith("SELECT s.* FROM public.platform_subscriptions")) {
      const invoice = fixtures.invoice(String(values[0]));
      const sub = invoice && fixtures.subscription(invoice.subscriptionId);
      return sub ? [sub] : [];
    }
    if (sql.startsWith("SELECT * FROM public.platform_invoices")) {
      const invoice = fixtures.invoice(String(values[0]));
      return invoice ? [invoice] : [];
    }
    if (sql.startsWith("INSERT INTO public.platform_payments")) {
      const [
        id,
        invoiceId,
        organizationId,
        amount,
        currency,
        provider,
        transactionRef,
        paymentDate,
        recordedBy,
        payload,
      ] = values;
      if (
        fixtures
          .payments()
          .some(
            (row) =>
              row.provider === provider &&
              row.transactionRef === transactionRef,
          )
      )
        return [];
      const payment: PlatformPayment = {
        id: String(id),
        invoiceId: String(invoiceId),
        organizationId: String(organizationId),
        amount: new Decimal(String(amount)),
        currency: String(currency),
        provider: provider as PlatformPayment["provider"],
        transactionRef: String(transactionRef),
        paymentDate: paymentDate as Date,
        recordedBy: String(recordedBy),
        providerPayload: payload === null ? null : JSON.parse(String(payload)),
        note: null,
        receiptUrl: null,
        reconciliationId: null,
        providerFee: new Decimal(0),
        netSettlement: null,
        settledAt: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      fixtures.savePayment(payment);
      return [payment];
    }
    if (sql.startsWith("SELECT COALESCE(sum(amount),0)")) {
      const rows = fixtures
        .payments()
        .filter((row) => row.invoiceId === values[2]);
      return [
        {
          total: rows.reduce((sum, row) => sum.add(row.amount), new Decimal(0)),
          incompatible: rows.filter(
            (row) =>
              row.organizationId !== values[0] ||
              row.currency !== values[1] ||
              row.amount.lte(0),
          ).length,
        },
      ];
    }
    throw new Error("Unexpected SQL in legacy settlement unit adapter");
  };
  return {
    queryRaw,
    findPayment(provider: string, transactionRef: string) {
      return (
        fixtures
          .payments()
          .find(
            (row) =>
              row.provider === provider &&
              row.transactionRef === transactionRef,
          ) ?? null
      );
    },
    transaction<T>(run: () => Promise<T>): Promise<T> {
      const next = tail.then(run);
      tail = next.then(
        () => undefined,
        () => undefined,
      );
      return next;
    },
  };
}
