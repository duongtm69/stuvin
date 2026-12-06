"use client";
import { useEffect, useRef, useState } from "react";
import type { EmailVerificationView } from "@/lib/email-journal-types";
import styles from "./email-journal.module.css";
function status(value: string, en: boolean) {
  const names: Record<string, [string, string]> = {
    VERIFIED: ["Bằng chứng khớp", "Evidence matched"],
    PENDING: ["Đang kiểm tra", "Checking"],
    CONFLICT: ["Còn mâu thuẫn", "Conflicting evidence"],
    UNAVAILABLE: ["Chưa đủ bằng chứng", "Evidence unavailable"],
    SENT: ["Đã tiếp nhận", "Accepted"],
    DELIVERED: ["Đã giao", "Delivered"],
    FAILED: ["Giao thất bại", "Delivery failed"],
    BOUNCED: ["Bị trả lại", "Bounced"],
    COMPLAINED: ["Có khiếu nại", "Complaint"],
  };
  return names[value.toUpperCase()]?.[en ? 1 : 0] ?? value;
}
function validProof(value: unknown): value is EmailVerificationView {
  if (!value || typeof value !== "object") return false;
  const row = value as Record<string, unknown>;
  if (
    typeof row.id !== "string" ||
    !row.id ||
    !["PENDING", "VERIFIED", "CONFLICT", "UNAVAILABLE"].includes(
      String(row.outcome),
    ) ||
    typeof row.expiresAt !== "string" ||
    !Number.isFinite(Date.parse(row.expiresAt))
  )
    return false;
  for (const field of [
    "errorCode",
    "providerMessageId",
    "lastEvent",
    "proposedState",
    "checkedAt",
    "appliedAt",
    "resultState",
  ])
    if (row[field] !== null && typeof row[field] !== "string") return false;
  for (const field of ["checkedAt", "appliedAt"])
    if (row[field] !== null && !Number.isFinite(Date.parse(String(row[field]))))
      return false;
  return (
    row.outcome !== "VERIFIED" ||
    Boolean(
      row.providerMessageId &&
      row.checkedAt &&
      row.lastEvent &&
      ["SENT", "DELIVERED", "FAILED", "BOUNCED", "COMPLAINED"].includes(
        String(row.proposedState),
      ),
    )
  );
}

export function EmailProviderReview({
  id,
  en,
  verifications,
  date,
  onChanged,
  onEarlier,
  hasEarlier,
  loading,
}: {
  id: string;
  en: boolean;
  verifications: EmailVerificationView[];
  date: (value: string | null) => string;
  onChanged: () => void;
  onEarlier: () => void;
  hasEarlier: boolean;
  loading: boolean;
}) {
  const [providerId, setProviderId] = useState("");
  const [proof, setProof] = useState<EmailVerificationView | null>(null);
  const [pending, setPending] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const active = useRef<AbortController | null>(null);
  const busy = useRef(false);
  useEffect(() => () => active.current?.abort(), []);
  async function perform(action: "verify" | "resolve") {
    if (busy.current) return;
    busy.current = true;
    const request = new AbortController();
    active.current?.abort();
    active.current = request;
    setPending(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(
        `/api/inbox/email-journal/${encodeURIComponent(id)}/${action}`,
        {
          method: "POST",
          cache: "no-store",
          signal: request.signal,
          headers: { "content-type": "application/json" },
          body: JSON.stringify(
            action === "verify"
              ? providerId.trim()
                ? { providerMessageId: providerId.trim() }
                : {}
              : { verificationId: proof?.id },
          ),
        },
      );
      const body = await response.json();
      if (request.signal.aborted) return;
      if (!response.ok) {
        if (action === "resolve") setProof(null);
        throw new Error(
          typeof body.error === "string"
            ? body.error
            : en
              ? "Verification failed."
              : "Không thể xác minh email.",
        );
      }
      if (
        !validProof(body.verification) ||
        (action === "resolve" &&
          (!body.verification.appliedAt ||
            body.verification.id !== proof?.id ||
            !body.verification.resultState))
      )
        throw new Error(
          en
            ? "The server returned an invalid verification receipt. Refresh the history to check the result."
            : "Phản hồi xác minh không hợp lệ. Hãy làm mới lịch sử để kiểm tra kết quả.",
        );
      setProof(body.verification);
      setMessage(
        action === "resolve"
          ? en
            ? "The verified result was applied and audited."
            : "Đã áp dụng kết quả xác minh và lưu audit."
          : body.verification.outcome === "VERIFIED"
            ? en
              ? "Provider evidence matches. Review the result before applying it."
              : "Bằng chứng provider khớp. Hãy kiểm tra kết quả trước khi áp dụng."
            : en
              ? "Evidence is incomplete or conflicting. This case remains open for review."
              : "Bằng chứng chưa đầy đủ hoặc còn mâu thuẫn. Vụ việc tiếp tục cần đối soát.",
      );
      onChanged();
    } catch (reason) {
      if (!request.signal.aborted)
        setError(
          reason instanceof Error
            ? reason.message
            : en
              ? "Verification failed."
              : "Không thể xác minh email.",
        );
    } finally {
      busy.current = false;
      if (!request.signal.aborted) setPending(false);
    }
  }
  return (
    <section
      className={styles.verification}
      aria-labelledby="email-provider-review-title"
    >
      <h3 id="email-provider-review-title">
        {en ? "Verify with provider" : "Xác minh với nhà cung cấp"}
      </h3>
      <p>
        {en
          ? "Check the provider record, then apply the verified result. This does not send another email."
          : "Kiểm tra bản ghi của nhà cung cấp, sau đó áp dụng kết quả đã xác minh. Thao tác này không gửi thêm email."}
      </p>
      <label>
        {en
          ? "Additional provider message ID (if the original response was lost)"
          : "Mã thư provider bổ sung (nếu đã mất phản hồi gửi)"}
        <input
          value={providerId}
          onChange={(event) => {
            setProviderId(event.target.value);
            setProof(null);
          }}
          maxLength={256}
          autoComplete="off"
          disabled={pending}
        />
      </label>
      <button
        type="button"
        onClick={() => void perform("verify")}
        disabled={pending || loading}
      >
        {pending
          ? en
            ? "Processing…"
            : "Đang xử lý…"
          : en
            ? "Check provider"
            : "Kiểm tra với nhà cung cấp"}
      </button>
      {error ? (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      ) : null}
      {message ? <p role="status">{message}</p> : null}
      {proof ? (
        <div className={styles.notice}>
          <p>
            {en ? "Provider result" : "Kết quả provider"}:{" "}
            <strong>{status(proof.proposedState ?? proof.outcome, en)}</strong>
          </p>
          <p>
            {en ? "Provider message ID" : "Mã thư nhà cung cấp"}:{" "}
            {proof.providerMessageId ?? "—"}
          </p>
          {proof.errorCode ? <p>{proof.errorCode}</p> : null}
          <p>
            {en ? "Verified at" : "Kiểm tra lúc"}: {date(proof.checkedAt)} ·{" "}
            {en ? "Valid until" : "Hiệu lực đến"}: {date(proof.expiresAt)}
          </p>
          {proof.outcome === "VERIFIED" && !proof.appliedAt ? (
            <button
              type="button"
              disabled={pending || loading}
              onClick={() => void perform("resolve")}
            >
              {en ? "Apply verified result" : "Áp dụng kết quả đã xác minh"}
            </button>
          ) : null}
        </div>
      ) : null}
      {verifications.length ? (
        <>
          <h3>
            {en ? "Provider verification history" : "Lịch sử xác minh provider"}
          </h3>
          <ol className={styles.timeline}>
            {verifications.map((row) => (
              <li key={row.id}>
                <strong>
                  {status(row.outcome, en)}
                  {row.lastEvent ? ` · ${status(row.lastEvent, en)}` : ""}
                </strong>
                <span>
                  {date(row.checkedAt)} · {row.providerMessageId ?? "—"}
                </span>
                {row.errorCode ? <code>{row.errorCode}</code> : null}
                {row.appliedAt ? (
                  <span>
                    {en ? "Applied" : "Đã áp dụng"}: {date(row.appliedAt)} ·{" "}
                    {row.resultState ? status(row.resultState, en) : "—"}
                  </span>
                ) : row.outcome === "VERIFIED" ? (
                  <button
                    type="button"
                    disabled={pending || loading}
                    onClick={() => {
                      setProof(row);
                      setError("");
                      setMessage("");
                    }}
                  >
                    {en ? "Review this evidence" : "Xem bằng chứng này"}
                  </button>
                ) : null}
              </li>
            ))}
          </ol>
        </>
      ) : null}
      {hasEarlier ? (
        <button type="button" disabled={pending || loading} onClick={onEarlier}>
          {en ? "Load earlier verifications" : "Xem các lần xác minh trước"}
        </button>
      ) : null}
    </section>
  );
}
