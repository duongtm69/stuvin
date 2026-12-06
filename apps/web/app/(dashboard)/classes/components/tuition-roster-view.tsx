"use client";
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  tuitionStatuses,
  type TuitionRosterItem,
  type TuitionStatus,
} from "@stuvin/finance/tuition-roster-types";
import {
  tuitionRosterSchema,
  formatTuitionMoney,
} from "@/lib/tuition-roster-contract";
import { emailDeliveryResultSchema } from "@/lib/email-delivery-result-schema";
import { TuitionCollectionDialog } from "./tuition-collection-dialog";
import { EnrollmentBillingDialog } from "./enrollment-billing-dialog";
import { TuitionRefundObligationDialog } from "./tuition-refund-obligation-dialog";
import { billingStorageKey } from "@/lib/enrollment-billing-contract";

const labels: Record<TuitionStatus, [string, string]> = {
  PAID: ["Paid", "Đã thanh toán"],
  PARTIALLY_PAID: ["Partially paid", "Đã trả một phần"],
  PENDING: ["Pending", "Chờ thu"],
  OVERDUE: ["Overdue", "Quá hạn"],
  UNBILLED: ["Not invoiced", "Chưa lập hóa đơn"],
  NO_CHARGE: ["No charge", "Không thu phí"],
  COVERED: ["Covered by credit", "Đã dùng credit"],
  CANCELLED: ["Cancelled", "Đã hủy"],
  REFUNDED: ["Refunded", "Đã hoàn tiền"],
  REVIEW_REQUIRED: ["Needs reconciliation", "Cần đối soát"],
};
function reviewMessage(code: string, isEn: boolean) {
  if (code === "BANK_RECONCILIATION_REQUIRED" || code === "INVALID_BANK_APPLICATION")
    return isEn
      ? "Reconcile bank receipts and unapplied funds before collecting again."
      : "Đối soát chứng từ ngân hàng và tiền chưa phân bổ trước khi thu tiếp.";
  if (code === "REFUND_RETURN_COMMERCIAL_REVIEW_REQUIRED")
    return isEn
      ? "The refund was returned to the studio. Confirm tuition obligations and access before adjusting or collecting again."
      : "Khoản hoàn đã được trả lại cho studio. Cần xác định nghĩa vụ học phí và quyền học trước khi điều chỉnh hoặc thu tiếp.";
  if (
    code.includes("PRICING") ||
    code.includes("PRICE") ||
    code.includes("CURRENCY")
  )
    return isEn
      ? "Confirm the recorded price and currency."
      : "Cần xác minh mức phí và tiền tệ đã ghi nhận.";
  if (code.includes("ENTITLEMENT"))
    return isEn
      ? "Check the credit booking and invoice to prevent duplicate collection."
      : "Kiểm tra credit đã dùng và hóa đơn để tránh thu trùng.";
  if (code.includes("REFUND"))
    return isEn
      ? "Reconcile the refund records before collecting again."
      : "Đối chiếu chứng từ hoàn tiền trước khi thu tiếp.";
  if (
    code.includes("ALLOCATION") ||
    code.includes("INSTALLMENT") ||
    code.includes("PLAN") ||
    code.includes("DEPOSIT") ||
    code.includes("LEDGER")
  )
    return isEn
      ? "Reconcile installments, allocations and adjustments."
      : "Đối chiếu các kỳ thu, khoản phân bổ và điều chỉnh.";
  if (code.includes("INVOICE") || code.includes("BINDING"))
    return isEn
      ? "Verify the invoice belongs to this enrollment and matches payment evidence."
      : "Xác minh đúng hóa đơn của đăng ký lớp và chứng từ thanh toán.";
  return isEn
    ? "Financial records disagree. Reconcile them before collecting again."
    : "Chứng từ tài chính chưa khớp. Cần đối soát trước khi thu tiếp.";
}
export function TuitionRosterView({
  canCollect,
  canSendReceipt,
  isEn,
}: {
  canCollect: boolean;
  canSendReceipt: boolean;
  isEn: boolean;
}) {
  const [search, setSearch] = useState(""),
    [status, setStatus] = useState(""),
    [page, setPage] = useState(1);
  const [selected, setSelected] = useState<TuitionRosterItem | null>(null);
  const [pendingPayments, setPendingPayments] = useState<string[]>([]);
  const [billingSelected, setBillingSelected] =
    useState<TuitionRosterItem | null>(null);
  const [pendingBilling, setPendingBilling] = useState<string[]>([]);
  const [obligationSelected, setObligationSelected] =
    useState<TuitionRosterItem | null>(null);
  const [pendingObligations, setPendingObligations] = useState<string[]>([]);
  const [billingNotice, setBillingNotice] = useState("");
  const client = useQueryClient();
  const query = useQuery({
    retry: false,
    queryKey: ["classes-tuition", search, status, page],
    queryFn: async ({ signal }) => {
      const params = new URLSearchParams({
        search,
        page: String(page),
        pageSize: "25",
        ...(status ? { status } : {}),
      });
      const response = await fetch(`/api/classes/tuition?${params}`, {
        signal,
        cache: "no-store",
      });
      const body = await response.json();
      if (!response.ok)
        throw new Error(
          body.error ||
            (isEn
              ? "Could not load tuition records."
              : "Không tải được công nợ học phí."),
        );
      return tuitionRosterSchema.parse(body);
    },
  });
  const receipt = useMutation({
    mutationFn: async (id: string) => {
      const response = await fetch(`/api/classes/tuition/${id}/send-receipt`, {
        method: "POST",
      });
      const body = await response.json();
      if (!response.ok)
        throw new Error(
          body.error ||
            (isEn
              ? "Could not queue the receipt."
              : "Không thể tạo yêu cầu gửi biên lai."),
        );
      const result = emailDeliveryResultSchema.safeParse(body);
      if (!result.success)
        throw new Error(
          isEn
            ? "No valid email acknowledgement was received."
            : "Không nhận được xác nhận email hợp lệ.",
        );
      return result.data;
    },
    onSuccess: (result) => alert(result.message),
    onError: (error) => alert(error.message),
  });
  useEffect(() => {
    try {
      setPendingPayments(
        (query.data?.data ?? [])
          .filter((item) =>
            sessionStorage.getItem(
              `STUVIN:tuition-payment:${item.enrollmentId}`,
            ),
          )
          .map((item) => item.enrollmentId),
      );
      setPendingBilling(
        (query.data?.data ?? [])
          .filter(
            (item) =>
              query.data?.viewerUserId &&
              sessionStorage.getItem(
                billingStorageKey(query.data.viewerUserId, item.enrollmentId),
              ),
          )
          .map((item) => item.enrollmentId),
      );
      setPendingObligations(
        (query.data?.data ?? [])
          .filter((item) =>
            sessionStorage.getItem(
              `STUVIN:tuition-refund-obligation:${item.enrollmentId}`,
            ),
          )
          .map((item) => item.enrollmentId),
      );
    } catch {
      setPendingPayments([]);
      setPendingBilling([]);
      setPendingObligations([]);
    }
  }, [query.data, selected, billingSelected, obligationSelected]);
  const timestamp = (value: string | null) =>
    value
      ? new Intl.DateTimeFormat(isEn ? "en-US" : "vi-VN", {
          dateStyle: "short",
          timeStyle: "short",
          timeZone: query.data!.timezone,
        }).format(new Date(value))
      : isEn
        ? "Not recorded"
        : "Chưa có";
  return (
    <section
      className="space-y-4"
      aria-label={isEn ? "Tuition collection records" : "Công nợ học phí"}
    >
      {billingNotice && (
        <p role="status" className="rounded-lg border p-3 text-sm">
          {billingNotice}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        <label className="text-sm text-[var(--text-secondary)]">
          {isEn ? "Search student or class" : "Tìm học viên hoặc lớp"}
          <input
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            className="ml-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] p-2 text-sm"
          />
        </label>
        <label className="text-sm text-[var(--text-secondary)]">
          {isEn ? "Status" : "Trạng thái"}
          <select
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setPage(1);
            }}
            className="ml-2 rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] p-2 text-sm"
          >
            <option value="">{isEn ? "All" : "Tất cả"}</option>
            {tuitionStatuses.map((value) => (
              <option key={value} value={value}>
                {labels[value][isEn ? 0 : 1]}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          onClick={() => query.refetch()}
          className="rounded-lg border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] px-3 text-sm"
        >
          {isEn ? "Refresh" : "Làm mới"}
        </button>
      </div>
      {query.isPending ? (
        <p role="status">
          {isEn ? "Loading tuition records…" : "Đang tải công nợ học phí…"}
        </p>
      ) : query.error ? (
        <p
          role="alert"
          className="rounded-lg border border-[var(--state-danger-border)] bg-[var(--state-danger-bg)] p-4 text-sm text-[var(--state-danger-text)]"
        >
          {isEn
            ? "Tuition records could not be verified. Refresh to retry."
            : "Không xác minh được dữ liệu công nợ. Vui lòng làm mới để thử lại."}
        </p>
      ) : (
        query.data && (
          <>
            <div className="space-y-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)] p-4 text-xs">
              <p className="font-semibold">
                {isEn
                  ? "Reconciled records across all filtered pages, grouped by currency"
                  : "Chứng từ đã đối chiếu trên toàn bộ kết quả lọc, tách theo tiền tệ"}
              </p>
              {query.data.kpis.byCurrency.map((total) => (
                <dl key={total.currency} className="grid gap-2 sm:grid-cols-4">
                  <div>
                    <dt>{isEn ? "Billed" : "Đã lập hóa đơn"}</dt>
                    <dd className="font-semibold">
                      {formatTuitionMoney(
                        total.billedAmount,
                        total.currency,
                        isEn,
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>{isEn ? "Collected" : "Đã thu"}</dt>
                    <dd className="font-semibold">
                      {formatTuitionMoney(
                        total.collectedAmount,
                        total.currency,
                        isEn,
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>{isEn ? "Refunded" : "Đã hoàn"}</dt>
                    <dd className="font-semibold">
                      {formatTuitionMoney(
                        total.refundedAmount,
                        total.currency,
                        isEn,
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>{isEn ? "Outstanding" : "Còn phải thu"}</dt>
                    <dd className="font-semibold">
                      {formatTuitionMoney(
                        total.outstandingAmount,
                        total.currency,
                        isEn,
                      )}
                    </dd>
                    {total.outstandingUnresolvedCount > 0 && (
                      <p>
                        {isEn
                          ? "Unresolved balances excluded: "
                          : "Dư nợ chưa xác định không cộng vào số trên: "}
                        {total.outstandingUnresolvedCount}
                      </p>
                    )}
                  </div>
                </dl>
              ))}
              {!query.data.kpis.byCurrency.length && (
                <p>
                  {isEn
                    ? "No reconciled monetary totals in this result."
                    : "Chưa có tổng tiền đã đối chiếu trong kết quả này."}
                </p>
              )}
              <p>
                {isEn
                  ? "Needs review / unbilled / credit-covered: "
                  : "Cần đối soát / chưa lập hóa đơn / dùng credit: "}
                {query.data.kpis.reviewCount} / {query.data.kpis.unbilledCount}{" "}
                / {query.data.kpis.coveredCount}
              </p>
              <p>
                {isEn
                  ? "Records excluded from these monetary totals: "
                  : "Số bản ghi không đưa vào tổng tiền trên: "}
                {query.data.kpis.excludedFromMoneyTotals}
              </p>
            </div>
            <div className="max-w-full overflow-x-auto rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-primary)]">
              <table className="w-full text-left text-xs">
                <caption className="p-3 text-left text-[var(--text-secondary)]">
                  {isEn
                    ? "Payment and attendance are separate. Dates use the studio timezone: "
                    : "Thanh toán và điểm danh độc lập. Ngày giờ theo studio: "}
                  {query.data.timezone}
                </caption>
                <thead className="bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]">
                  <tr>
                    {(isEn
                      ? [
                          "Student",
                          "Class",
                          "Established fee",
                          "Collected",
                          "Refunded",
                          "Outstanding",
                          "Due date",
                          "Last payment",
                          "Status",
                          "Actions",
                        ]
                      : [
                          "Học viên",
                          "Lớp",
                          "Mức phí xác định",
                          "Đã thu",
                          "Đã hoàn",
                          "Còn phải thu",
                          "Ngày đến hạn",
                          "Lần thu gần nhất",
                          "Trạng thái",
                          "Thao tác",
                        ]
                    ).map((label) => (
                      <th key={label} className="p-3 whitespace-nowrap">
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {query.data.data.map((item) => (
                    <tr key={item.id} className="border-t border-[var(--border-subtle)] align-top">
                      <td className="p-3">
                        <p className="font-semibold">{item.studentName}</p>
                        <p className="text-[var(--text-muted)]">{item.studentPhone}</p>
                      </td>
                      <td className="p-3">{item.className}</td>
                      {[
                        item.billedAmount,
                        item.collectedAmount,
                        item.refundedAmount,
                        item.outstandingAmount,
                      ].map((value, index) => (
                        <td
                          key={index}
                          className="p-3 whitespace-nowrap font-medium"
                        >
                          {formatTuitionMoney(value, item.currency, isEn)}
                        </td>
                      ))}
                      <td className="p-3">{timestamp(item.nextBillingDate)}</td>
                      <td className="p-3">{timestamp(item.lastPaidAt)}</td>
                      <td className="p-3">
                        <span
                          className={
                            item.status === "REVIEW_REQUIRED"
                              ? "text-[var(--state-warning-text)]"
                              : ""
                          }
                        >
                          {labels[item.status][isEn ? 0 : 1]}
                        </span>
                        {item.reviewReasons.length > 0 && (
                          <details className="mt-1">
                            <summary>{isEn ? "Details" : "Chi tiết"}</summary>
                            <ul className="mt-1 space-y-1">
                              {item.reviewReasons.map((reason) => (
                                <li key={reason}>
                                  {reviewMessage(reason, isEn)}
                                </li>
                              ))}
                            </ul>
                          </details>
                        )}
                      </td>
                      <td className="p-3">
                        <div className="flex flex-col gap-2">
                          {canCollect &&
                            (item.canIssueInvoice ||
                              pendingBilling.includes(item.enrollmentId)) && (
                              <button
                                type="button"
                                onClick={() => {
                                  setBillingNotice("");
                                  setBillingSelected(item);
                                }}
                                className="rounded-lg border border-[var(--border-default)] hover:bg-[var(--bg-surface-hover)] px-3 py-2"
                              >
                                {pendingBilling.includes(item.enrollmentId)
                                  ? isEn
                                    ? "Reconcile invoice request"
                                    : "Đối chiếu lập hóa đơn"
                                  : isEn
                                    ? "Prepare invoice"
                                    : "Lập hóa đơn"}
                              </button>
                            )}
                          {canCollect &&
                            (item.canCollect ||
                              pendingPayments.includes(item.enrollmentId)) && (
                              <button
                                type="button"
                                onClick={() => setSelected(item)}
                                className="rounded-lg bg-indigo-600 px-3 py-2 text-white"
                              >
                                {pendingPayments.includes(item.enrollmentId)
                                  ? isEn
                                    ? "Reconcile payment request"
                                    : "Đối chiếu lệnh thu"
                                  : isEn
                                    ? "Collect tuition"
                                    : "Thu học phí"}
                              </button>
                            )}
                          {canSendReceipt && item.canSendReceipt && (
                            <button
                              type="button"
                              disabled={receipt.isPending}
                              onClick={() => receipt.mutate(item.id)}
                              className="rounded-lg border border-[var(--border-default)] hover:bg-[var(--bg-surface-hover)] px-3 py-2 disabled:opacity-50"
                            >
                              {isEn
                                ? "Send latest payment receipt"
                                : "Gửi biên lai gần nhất"}
                            </button>
                          )}
                          {canCollect &&
                            item.invoiceId &&
                            ((item.status === "REVIEW_REQUIRED" &&
                              item.refundedAmount &&
                              item.refundedAmount !== "0.0000") ||
                              pendingObligations.includes(
                                item.enrollmentId,
                              )) && (
                              <button
                                type="button"
                                onClick={() => {
                                  setBillingNotice("");
                                  setObligationSelected(item);
                                }}
                                className="rounded-lg border border-[var(--state-warning-border)] bg-[var(--state-warning-bg)] px-3 py-2 text-[var(--state-warning-text)]"
                              >
                                {pendingObligations.includes(item.enrollmentId)
                                  ? isEn
                                    ? "Reconcile obligation request"
                                    : "Đối chiếu lệnh nghĩa vụ"
                                  : isEn
                                    ? "Resolve refund obligation (B3)"
                                    : "Xử lý nghĩa vụ sau hoàn tiền"}
                              </button>
                            )}
                        </div>
                      </td>
                    </tr>
                  ))}
                  {!query.data.data.length && (
                    <tr>
                      <td colSpan={10} className="p-6 text-center">
                        {isEn
                          ? "No tuition records on this page."
                          : "Không có bản ghi học phí trên trang này."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <nav
              aria-label={isEn ? "Tuition pages" : "Trang công nợ học phí"}
              className="flex items-center gap-3 text-sm"
            >
              <button
                type="button"
                disabled={page === 1}
                onClick={() => setPage((value) => value - 1)}
                className="rounded-lg border px-3 py-2 disabled:opacity-50"
              >
                {isEn ? "Previous" : "Trang trước"}
              </button>
              <span>
                {isEn ? "Page" : "Trang"} {page} · {query.data.total}{" "}
                {isEn ? "records" : "bản ghi"}
              </span>
              <button
                type="button"
                disabled={page * query.data.pageSize >= query.data.total}
                onClick={() => setPage((value) => value + 1)}
                className="rounded-lg border px-3 py-2 disabled:opacity-50"
              >
                {isEn ? "Next" : "Trang sau"}
              </button>
            </nav>
          </>
        )
      )}
      {selected && canCollect && (
        <TuitionCollectionDialog
          enrollmentId={selected.enrollmentId}
          studentName={selected.studentName}
          isEn={isEn}
          onClose={() => setSelected(null)}
          onPaid={() =>
            client.invalidateQueries({ queryKey: ["classes-tuition"] })
          }
        />
      )}
      {billingSelected && canCollect && query.data && (
        <EnrollmentBillingDialog
          key={`${query.data.viewerUserId}:${billingSelected.enrollmentId}`}
          enrollmentId={billingSelected.enrollmentId}
          viewerId={query.data.viewerUserId}
          timezone={query.data.timezone}
          isEn={isEn}
          onClose={() => setBillingSelected(null)}
          onIssued={() => {
            setBillingNotice(isEn ? "Invoice issued." : "Đã lập hóa đơn.");
            void client.invalidateQueries({ queryKey: ["classes-tuition"] });
          }}
        />
      )}
      {obligationSelected && canCollect && (
        <TuitionRefundObligationDialog
          key={obligationSelected.enrollmentId}
          item={obligationSelected}
          isEn={isEn}
          onClose={() => setObligationSelected(null)}
          onResolved={() => {
            setBillingNotice(
              isEn
                ? "Tuition obligation disposition recorded."
                : "Đã xử lý nghĩa vụ học phí sau hoàn tiền tại STUVIN.",
            );
            void client.invalidateQueries({ queryKey: ["classes-tuition"] });
          }}
        />
      )}
    </section>
  );
}
