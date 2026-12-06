"use client";
import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { z } from "zod";
import {
  formatTuitionMoney,
  tuitionCommandSchema,
  tuitionPaymentResultSchema,
  tuitionQuoteSchema,
} from "@/lib/tuition-roster-contract";

type Command = z.infer<typeof tuitionCommandSchema>;
export function TuitionCollectionDialog({
  enrollmentId,
  studentName,
  isEn,
  onClose,
  onPaid,
}: {
  enrollmentId: string;
  studentName: string;
  isEn: boolean;
  onClose(): void;
  onPaid(): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    cancel = useRef<HTMLButtonElement>(null);
  const initializedQuote = useRef<string | null>(null);
  const storageKey = `STUVIN:tuition-payment:${enrollmentId}`;
  const [saved, setSaved] = useState<Command | null>(null),
    [ready, setReady] = useState(false);
  const [amount, setAmount] = useState(""),
    [method, setMethod] = useState<"" | Command["paymentMethod"]>("");
  const [confirmed, setConfirmed] = useState(false),
    [error, setError] = useState("");
  useEffect(() => {
    const element = dialog.current,
      previousOverflow = document.body.style.overflow;
    element?.showModal();
    document.body.style.overflow = "hidden";
    cancel.current?.focus();
    try {
      const raw = sessionStorage.getItem(storageKey);
      if (raw) {
        const previous = tuitionCommandSchema.parse(JSON.parse(raw));
        setSaved(previous);
        setAmount(previous.amount);
        setMethod(previous.paymentMethod);
        setConfirmed(true);
      }
      setReady(true);
    } catch {
      setError(
        isEn
          ? "The saved payment request could not be read. Reconcile it before collecting again."
          : "Không đọc được lệnh thu đã lưu. Cần đối soát trước khi thu tiếp.",
      );
    }
    return () => {
      element?.close();
      document.body.style.overflow = previousOverflow;
    };
  }, [storageKey, isEn]);
  const quote = useQuery({
    queryKey: ["tuition-collection-quote", enrollmentId],
    enabled: ready && !saved,
    queryFn: async ({ signal }) => {
      const response = await fetch(
        `/api/classes/tuition/${enrollmentId}/collect`,
        { cache: "no-store", signal },
      );
      const body = await response.json();
      if (!response.ok)
        throw new Error(body.error || "Không tải được công nợ hiện tại.");
      return tuitionQuoteSchema.parse(body);
    },
    staleTime: 0,
    retry: false,
  });
  useEffect(() => {
    if (
      quote.data &&
      !saved &&
      initializedQuote.current !== quote.data.quoteHash
    ) {
      initializedQuote.current = quote.data.quoteHash;
      setAmount(quote.data.maximumAmount);
    }
  }, [quote.data, saved]);
  const mutation = useMutation({
    mutationFn: async () => {
      let command = saved;
      if (!command) {
        if (!quote.data || !method)
          throw new Error(
            isEn
              ? "Select a payment method."
              : "Vui lòng chọn phương thức thu.",
          );
        command = tuitionCommandSchema.parse({
          invoiceId: quote.data.invoiceId,
          amount,
          currency: quote.data.currency,
          paymentMethod: method,
          quoteHash: quote.data.quoteHash,
          confirmed,
          commandKey: crypto.randomUUID(),
        });
        // Persist the exact intent before HTTP. Reload/close/retry must reuse it after an uncertain response.
        sessionStorage.setItem(storageKey, JSON.stringify(command));
        setSaved(command);
      }
      const response = await fetch(
        `/api/classes/tuition/${enrollmentId}/collect`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(command),
          signal: AbortSignal.timeout(15000),
        },
      );
      const body = await response.json();
      if (!response.ok) {
        if (
          response.status === 400 &&
          body.code === "TUITION_PAYMENT_INPUT_INVALID"
        ) {
          // This rejection occurs before the payment transaction starts. The operator can correct it.
          sessionStorage.removeItem(storageKey);
          setSaved(null);
          setConfirmed(false);
        }
        if (body.code === "TUITION_QUOTE_CHANGED") {
          sessionStorage.removeItem(storageKey);
          setSaved(null);
          setConfirmed(false);
          setAmount("");
          await quote.refetch();
        }
        throw new Error(
          body.error ||
            (isEn
              ? "Payment could not be confirmed."
              : "Chưa thể xác nhận khoản thu."),
        );
      }
      const result = tuitionPaymentResultSchema.parse(body);
      if (
        result.invoiceId !== command.invoiceId ||
        result.currency !== command.currency ||
        result.amount !==
          `${command.amount.split(".")[0]}.${(command.amount.split(".")[1] ?? "").padEnd(4, "0")}`
      )
        throw new Error(
          isEn
            ? "Payment acknowledgement does not match the request."
            : "Xác nhận thanh toán không khớp yêu cầu.",
        );
      return result;
    },
    onSuccess: () => {
      sessionStorage.removeItem(storageKey);
      onPaid();
      onClose();
    },
    onError: (reason) =>
      setError(
        reason instanceof z.ZodError
          ? isEn
            ? "No valid payment acknowledgement was received. Retry the same request."
            : "Chưa nhận được xác nhận thanh toán hợp lệ. Hãy thử lại cùng lệnh."
          : reason.message,
      ),
  });
  const currency = saved?.currency ?? quote.data?.currency ?? null;
  return (
    <dialog
      ref={dialog}
      onCancel={(event) => {
        event.preventDefault();
        if (!mutation.isPending) onClose();
      }}
      aria-labelledby="tuition-collection-title"
      className="m-auto w-[calc(100%_-_2rem)] max-w-lg max-h-[90dvh] overflow-y-auto rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 text-[var(--text-primary)] shadow-xl backdrop:bg-black/40"
    >
      <h2 id="tuition-collection-title" className="text-lg font-bold">
        {isEn ? "Confirm tuition collection" : "Xác nhận thu học phí"}
      </h2>
      <p className="mt-2 text-sm text-[var(--text-secondary)]">{studentName}</p>
      {saved && (
        <p role="status" className="mt-3 text-sm text-[var(--state-warning-text)]">
          {isEn
            ? "An existing payment request awaits acknowledgement. Retry this same request to reconcile it."
            : "Lệnh thu đã được lưu và đang chờ xác nhận. Thử lại cùng lệnh để đối chiếu kết quả."}
        </p>
      )}
      {quote.isPending && !saved && (
        <p role="status" className="mt-4 text-sm">
          {isEn ? "Loading current balance…" : "Đang tải công nợ hiện tại…"}
        </p>
      )}
      {quote.error && !saved && (
        <p role="alert" className="mt-4 text-sm text-[var(--state-danger-text)]">
          {quote.error.message}
        </p>
      )}
      {(quote.data || saved) && (
        <form
          className="mt-4 space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            setError("");
            mutation.mutate();
          }}
        >
          {!saved && (
            <p className="text-sm">
              {isEn ? "Outstanding: " : "Còn phải thu: "}
              {formatTuitionMoney(quote.data!.maximumAmount, currency, isEn)}
            </p>
          )}
          <label className="block text-sm font-medium">
            {isEn ? "Amount actually received" : "Số tiền thực nhận"}
            <input
              aria-label={
                isEn ? "Amount actually received" : "Số tiền thực nhận"
              }
              type="text"
              inputMode="decimal"
              value={amount}
              onChange={(event) => setAmount(event.target.value)}
              readOnly={Boolean(saved)}
              required
              pattern="(0|[1-9][0-9]{0,14})([.][0-9]{1,4})?"
              className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] p-2"
            />
          </label>
          <p className="text-sm">
            {isEn ? "Currency: " : "Tiền tệ: "}
            {currency}
          </p>
          <label className="block text-sm font-medium">
            {isEn ? "Payment method" : "Phương thức thu"}
            <select
              aria-label={isEn ? "Payment method" : "Phương thức thu"}
              value={method}
              onChange={(event) =>
                setMethod(event.target.value as typeof method)
              }
              disabled={Boolean(saved)}
              required
              className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] p-2"
            >
              <option value="">
                {isEn ? "Select method" : "Chọn phương thức"}
              </option>
              <option value="CASH">{isEn ? "Cash" : "Tiền mặt"}</option>
              <option value="BANK_TRANSFER_MANUAL">
                {isEn
                  ? "Bank transfer verified by staff"
                  : "Chuyển khoản đã kiểm tra"}
              </option>
            </select>
          </label>
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              checked={confirmed}
              disabled={Boolean(saved)}
              onChange={(event) => setConfirmed(event.target.checked)}
              required
              className="mt-1"
            />
            <span>
              {isEn
                ? "I have verified receipt of this amount using the selected method."
                : "Tôi đã kiểm tra và thực nhận số tiền này theo phương thức đã chọn."}
            </span>
          </label>
          {error && (
            <p role="alert" className="text-sm text-[var(--state-danger-text)]">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={!ready || mutation.isPending || !confirmed || !method}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
          >
            {mutation.isPending
              ? isEn
                ? "Recording…"
                : "Đang ghi nhận…"
              : saved
                ? isEn
                  ? "Retry same request"
                  : "Thử lại cùng lệnh"
                : isEn
                  ? "Record received payment"
                  : "Ghi nhận tiền đã thu"}
          </button>
        </form>
      )}
      {error && !quote.data && !saved && (
        <p role="alert" className="mt-4 text-sm text-[var(--state-danger-text)]">
          {error}
        </p>
      )}
      <button
        ref={cancel}
        type="button"
        onClick={onClose}
        disabled={mutation.isPending}
        className="mt-4 rounded-lg border border-[var(--border-default)] hover:bg-[var(--bg-surface-hover)] px-4 py-2 text-sm"
      >
        {isEn ? "Close" : "Đóng"}
      </button>
    </dialog>
  );
}
