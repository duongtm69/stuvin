"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { z } from "zod";
import {
  billingSelectionSchema,
  billingOptionsSchema,
  billingQuoteSchema,
  billingCommandSchema,
  savedBillingCommandSchema,
  billingStorageKey,
  verifyBillingResult,
  type BillingCommand,
} from "@/lib/enrollment-billing-contract";
import { studioDeadlineCandidates } from "@/lib/studio-deadline";
import { formatTuitionMoney } from "@/lib/tuition-roster-contract";

type Quote = z.infer<typeof billingQuoteSchema>;
export function EnrollmentBillingDialog({
  enrollmentId,
  viewerId,
  timezone,
  isEn,
  onClose,
  onIssued,
}: {
  enrollmentId: string;
  viewerId: string;
  timezone: string;
  isEn: boolean;
  onClose(): void;
  onIssued(): void;
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    cancel = useRef<HTMLButtonElement>(null);
  const storageKey = billingStorageKey(viewerId, enrollmentId);
  const [saved, setSaved] = useState<BillingCommand | null>(null),
    [ready, setReady] = useState(false);
  const [payerKey, setPayerKey] = useState(""),
    [dueMode, setDueMode] = useState<"" | "NONE" | "DATE">("");
  const [localDate, setLocalDate] = useState(""),
    [foldInstant, setFoldInstant] = useState(""),
    [note, setNote] = useState("");
  const [preview, setPreview] = useState<Quote | null>(null),
    [confirmed, setConfirmed] = useState(false),
    [error, setError] = useState("");
  const t = (en: string, vi: string) => (isEn ? en : vi);
  useEffect(() => {
    const element = dialog.current,
      overflow = document.body.style.overflow;
    element?.showModal();
    document.body.style.overflow = "hidden";
    cancel.current?.focus();
    try {
      const raw = sessionStorage.getItem(storageKey);
      if (raw)
        setSaved(savedBillingCommandSchema.parse(JSON.parse(raw)).command);
      setReady(true);
    } catch {
      setError(
        isEn
          ? "The saved invoice request could not be read. Reconcile it before issuing another invoice."
          : "Không đọc được yêu cầu lập hóa đơn đã lưu. Cần đối soát trước khi lập tiếp.",
      );
    }
    return () => {
      element?.close();
      document.body.style.overflow = overflow;
    };
  }, [storageKey, isEn]);
  const options = useQuery({
    queryKey: ["enrollment-billing-options", viewerId, enrollmentId],
    enabled: ready && !saved,
    retry: false,
    staleTime: 0,
    queryFn: async ({ signal }) => {
      const response = await fetch(
        `/api/classes/tuition/${enrollmentId}/invoice`,
        { signal, cache: "no-store" },
      );
      const body = await response.json();
      if (!response.ok)
        throw new Error(
          body.error ||
            t(
              "Could not load billing details.",
              "Không tải được thông tin lập hóa đơn.",
            ),
        );
      const value = billingOptionsSchema.parse(body);
      if (value.enrollmentId !== enrollmentId)
        throw new Error(
          t(
            "Billing details do not match the enrollment.",
            "Thông tin hóa đơn không khớp đăng ký lớp.",
          ),
        );
      return value;
    },
  });
  const keyOf = (payer: {
    customerProfileId: string;
    financialRelationshipId: string | null;
  }) =>
    payer.financialRelationshipId === null
      ? `self:${payer.customerProfileId}`
      : `relationship:${payer.financialRelationshipId}`;
  const selectedPayer = options.data?.payers.find(
    (payer) => keyOf(payer) === payerKey,
  );
  const candidates = useMemo(() => {
    try {
      return studioDeadlineCandidates(localDate, timezone);
    } catch {
      return [];
    }
  }, [localDate, timezone]);
  const dueAt =
    dueMode === "NONE"
      ? null
      : candidates.length === 1
        ? candidates[0]!
        : candidates.includes(foldInstant)
          ? foldInstant
          : undefined;
  function changed() {
    setPreview(null);
    setConfirmed(false);
    setError("");
  }
  const quote = useMutation({
    mutationFn: async () => {
      if (!selectedPayer || dueMode === "" || dueAt === undefined)
        throw new Error(
          t(
            "Select the payer and an unambiguous due date, or explicitly choose no due date.",
            "Chọn người thanh toán và thời hạn hợp lệ, hoặc chọn rõ không ấn định hạn.",
          ),
        );
      const selection = billingSelectionSchema.parse({
        payerCustomerProfileId: selectedPayer.customerProfileId,
        financialRelationshipId: selectedPayer.financialRelationshipId,
        dueAt,
        confirmationSource: "STAFF_RECORDED",
        confirmationNote: note,
      });
      const response = await fetch(
        `/api/classes/tuition/${enrollmentId}/invoice/quote`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(selection),
          signal: AbortSignal.timeout(15000),
        },
      );
      const body = await response.json();
      if (!response.ok)
        throw new Error(
          body.error ||
            t("Could not prepare the invoice.", "Chưa thể xem trước hóa đơn."),
        );
      const value = billingQuoteSchema.parse(body);
      if (
        value.enrollmentId !== enrollmentId ||
        value.actorId !== viewerId ||
        value.payerCustomerProfileId !== selection.payerCustomerProfileId ||
        value.financialRelationshipId !== selection.financialRelationshipId ||
        value.dueAt !== selection.dueAt ||
        value.confirmationNote !== selection.confirmationNote
      )
        throw new Error(
          t(
            "Invoice preview does not match your request. Refresh and review it again.",
            "Bản xem trước không khớp yêu cầu. Tải lại và kiểm tra thông tin.",
          ),
        );
      return value;
    },
    onSuccess: (value) => {
      setPreview(value);
      setConfirmed(false);
      setError("");
    },
    onError: (reason) =>
      setError(
        reason instanceof z.ZodError
          ? t(
              "Review the payer, due date and confirmation note (at least 10 characters).",
              "Kiểm tra người thanh toán, thời hạn và căn cứ xác nhận (ít nhất 10 ký tự).",
            )
          : reason.message,
      ),
  });
  const issue = useMutation({
    mutationFn: async () => {
      let command = saved;
      if (!command) {
        if (!preview || !confirmed)
          throw new Error(
            t(
              "Review and confirm the invoice first.",
              "Vui lòng xem trước và xác nhận hóa đơn.",
            ),
          );
        command = billingCommandSchema.parse({
          payerCustomerProfileId: preview.payerCustomerProfileId,
          financialRelationshipId: preview.financialRelationshipId,
          dueAt: preview.dueAt,
          confirmationSource: preview.confirmationSource,
          confirmationNote: preview.confirmationNote,
          amount: preview.amount,
          currency: preview.currency,
          quoteHash: preview.quoteHash,
          commandKey: crypto.randomUUID(),
          confirmed: true,
        });
        try {
          sessionStorage.setItem(
            storageKey,
            JSON.stringify({ version: 1, command }),
          );
        } catch {
          throw new Error(
            t(
              "The request could not be saved safely. Check your browser storage and try again.",
              "Không lưu được yêu cầu an toàn. Kiểm tra khả năng lưu trữ của trình duyệt rồi thử lại.",
            ),
          );
        }
        setSaved(command);
      }
      const response = await fetch(
        `/api/classes/tuition/${enrollmentId}/invoice`,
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
          (response.status === 400 &&
            ["BILLING_INPUT_INVALID", "BILLING_PRICE_INVALID"].includes(
              body.code,
            )) ||
          body.code === "BILLING_QUOTE_CHANGED"
        ) {
          sessionStorage.removeItem(storageKey);
          setSaved(null);
          setPreview(null);
          setConfirmed(false);
          await options.refetch();
        }
        throw new Error(
          body.error ||
            t(
              "Invoice issuance could not be confirmed. Retry this same request.",
              "Chưa xác nhận được kết quả lập hóa đơn. Thử lại cùng yêu cầu.",
            ),
        );
      }
      return verifyBillingResult(body, command, enrollmentId);
    },
    onSuccess: () => {
      sessionStorage.removeItem(storageKey);
      onIssued();
      onClose();
    },
    onError: (reason) =>
      setError(
        reason instanceof z.ZodError ||
          reason.message === "BILLING_ACKNOWLEDGEMENT_MISMATCH"
          ? t(
              "No matching invoice acknowledgement was received. Retry this same request.",
              "Chưa nhận được xác nhận hóa đơn khớp yêu cầu. Thử lại cùng yêu cầu.",
            )
          : reason.message,
      ),
  });
  const busy = quote.isPending || issue.isPending;
  const dateLabel = (instant: string | null) =>
    instant === null
      ? t("No due date agreed", "Không ấn định hạn thanh toán")
      : new Intl.DateTimeFormat(isEn ? "en-GB" : "vi-VN", {
          timeZone: timezone,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          timeZoneName: "shortOffset",
          hourCycle: "h23",
        }).format(new Date(instant));
  return (
    <dialog
      ref={dialog}
      aria-labelledby="enrollment-billing-title"
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      className="m-auto w-[calc(100%_-_2rem)] max-w-lg max-h-[90dvh] overflow-y-auto rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 text-[var(--text-primary)] shadow-xl backdrop:bg-black/40"
    >
      <h2 id="enrollment-billing-title" className="text-lg font-bold">
        {t("Confirm invoice details", "Xác nhận lập hóa đơn")}
      </h2>
      <p className="mt-2 text-sm text-[var(--text-secondary)]">
        {t(
          "Record the billing instructions. Payments are recorded in the tuition collection step.",
          "Ghi nhận thông tin lập hóa đơn. Khoản thu được ghi nhận ở bước thu học phí.",
        )}
      </p>
      {saved ? (
        <div className="mt-4 space-y-3">
          <p role="status" className="text-sm text-[var(--state-warning-text)]">
            {t(
              "An invoice request is awaiting acknowledgement. Retry the saved request to reconcile its result.",
              "Yêu cầu lập hóa đơn đang chờ xác nhận. Thử lại yêu cầu đã lưu để đối chiếu kết quả.",
            )}
          </p>
          <p className="font-semibold">
            {formatTuitionMoney(saved.amount, saved.currency, isEn)}
          </p>
          <p className="text-sm">{dateLabel(saved.dueAt)}</p>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setError("");
              issue.mutate();
            }}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-white disabled:opacity-50"
          >
            {t("Retry the saved request", "Thử lại cùng yêu cầu")}
          </button>
        </div>
      ) : (
        <>
          {options.isPending && ready && (
            <p role="status" className="mt-4 text-sm">
              {t("Loading billing details…", "Đang tải thông tin lập hóa đơn…")}
            </p>
          )}
          {options.error && (
            <div role="alert" className="mt-4 text-sm text-[var(--state-danger-text)]">
              <p>{options.error.message}</p>
              <button
                type="button"
                onClick={() => options.refetch()}
                className="mt-2 rounded border border-[var(--border-default)] hover:bg-[var(--bg-surface-hover)] px-3 py-2"
              >
                {t("Refresh", "Tải lại")}
              </button>
            </div>
          )}
          {options.data && ready && !options.error && !options.isFetching && (
            <form
              className="mt-4 space-y-4"
              onSubmit={(event) => {
                event.preventDefault();
                setError("");
                quote.mutate();
              }}
            >
              <p className="text-sm">
                {options.data.studentName} · {options.data.className}
              </p>
              <p className="font-semibold">
                {formatTuitionMoney(
                  options.data.amount,
                  options.data.currency,
                  isEn,
                )}
              </p>
              <fieldset disabled={busy} className="space-y-4">
                <label className="block text-sm font-medium">
                  {t("Payer", "Người thanh toán")}
                  <select
                    required
                    value={payerKey}
                    onChange={(event) => {
                      setPayerKey(event.target.value);
                      changed();
                    }}
                    className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] p-2"
                  >
                    <option value="">
                      {t("Select a payer", "Chọn người thanh toán")}
                    </option>
                    {options.data.payers.map((payer) => (
                      <option key={keyOf(payer)} value={keyOf(payer)}>
                        {payer.fullName} ·{" "}
                        {payer.financialRelationshipId === null
                          ? t("Self", "Tự thanh toán")
                          : t("Financial contact", "Liên hệ tài chính")}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-sm font-medium">
                  {t("Payment deadline", "Thời hạn thanh toán")}
                  <select
                    required
                    value={dueMode}
                    onChange={(event) => {
                      setDueMode(event.target.value as typeof dueMode);
                      setFoldInstant("");
                      changed();
                    }}
                    className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] p-2"
                  >
                    <option value="">
                      {t(
                        "Select the agreed deadline",
                        "Chọn thời hạn đã thống nhất",
                      )}
                    </option>
                    <option value="NONE">
                      {t("No due date agreed", "Không ấn định hạn thanh toán")}
                    </option>
                    <option value="DATE">
                      {t("Set a due date", "Ấn định ngày giờ")}
                    </option>
                  </select>
                </label>
                {dueMode === "DATE" && (
                  <div>
                    <label className="block text-sm font-medium">
                      {t("Due date and time", "Ngày giờ đến hạn")} · {timezone}
                      <input
                        type="datetime-local"
                        required
                        value={localDate}
                        onChange={(event) => {
                          setLocalDate(event.target.value);
                          setFoldInstant("");
                          changed();
                        }}
                        className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] p-2"
                      />
                    </label>
                    {localDate && !candidates.length && (
                      <p role="alert" className="mt-1 text-sm text-[var(--state-danger-text)]">
                        {t(
                          "This local time does not exist. Select another date or time.",
                          "Giờ này không tồn tại trong múi giờ studio. Chọn ngày giờ khác.",
                        )}
                      </p>
                    )}
                    {candidates.length > 1 && (
                      <label className="mt-2 block text-sm">
                        {t(
                          "This clock time occurs twice. Select the intended instant.",
                          "Giờ này xuất hiện hai lần. Chọn đúng mốc thời gian.",
                        )}
                        <select
                          required
                          value={foldInstant}
                          onChange={(event) => {
                            setFoldInstant(event.target.value);
                            changed();
                          }}
                          className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] p-2"
                        >
                          <option value="">
                            {t("Select an instant", "Chọn mốc thời gian")}
                          </option>
                          {candidates.map((instant) => (
                            <option key={instant} value={instant}>
                              {dateLabel(instant)}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                )}
                <label className="block text-sm font-medium">
                  {t(
                    "Basis for the recorded billing instructions",
                    "Căn cứ xác nhận thông tin thanh toán",
                  )}
                  <textarea
                    required
                    minLength={10}
                    maxLength={2000}
                    value={note}
                    onChange={(event) => {
                      setNote(event.target.value);
                      changed();
                    }}
                    rows={3}
                    className="mt-1 w-full rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] p-2"
                  />
                </label>
                <button
                  type="submit"
                  className="rounded-lg border border-[var(--border-default)] hover:bg-[var(--bg-surface-hover)] px-4 py-2 disabled:opacity-50"
                >
                  {t("Preview invoice", "Xem trước hóa đơn")}
                </button>
              </fieldset>
              {preview && (
                <section
                  aria-label={t("Invoice preview", "Bản xem trước hóa đơn")}
                  className="space-y-3 border-t border-[var(--border-subtle)] pt-4"
                >
                  <p className="font-semibold">
                    {preview.payerName} ·{" "}
                    {formatTuitionMoney(preview.amount, preview.currency, isEn)}
                  </p>
                  <p className="text-sm">{dateLabel(preview.dueAt)}</p>
                  <p className="whitespace-pre-wrap text-sm">
                    {preview.confirmationNote}
                  </p>
                  <label className="flex items-start gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={confirmed}
                      disabled={busy}
                      onChange={(event) => setConfirmed(event.target.checked)}
                      className="mt-1"
                    />
                    <span>
                      {t(
                        "I have reviewed and recorded the payer, price and deadline shown above.",
                        "Tôi đã đối chiếu và ghi nhận người thanh toán, mức phí và thời hạn nêu trên.",
                      )}
                    </span>
                  </label>
                  <button
                    type="button"
                    disabled={!confirmed || busy}
                    onClick={() => {
                      setError("");
                      issue.mutate();
                    }}
                    className="rounded-lg bg-indigo-600 px-4 py-2 text-white disabled:opacity-50"
                  >
                    {t("Issue invoice", "Lập hóa đơn")}
                  </button>
                </section>
              )}
            </form>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="mt-4 text-sm text-[var(--state-danger-text)]">
          {error}
        </p>
      )}
      <button
        ref={cancel}
        type="button"
        disabled={busy}
        onClick={onClose}
        className="mt-5 rounded-lg border border-[var(--border-default)] hover:bg-[var(--bg-surface-hover)] px-4 py-2 disabled:opacity-50"
      >
        {t("Close", "Đóng")}
      </button>
    </dialog>
  );
}
