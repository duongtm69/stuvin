"use client";

/**
 * apps/web/app/customer/appointments/components/cancel-appointment-modal.tsx
 *
 * Confirmation and reason selection modal for appointment cancellation.
 */

import { CustomerAppointmentDialog } from '@/components/appointments/customer-appointment-dialog';
import React, { useState, useEffect, useRef } from "react";
import { useLocale } from "next-intl";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { X, WarningCircle, SpinnerGap, Trash } from "@phosphor-icons/react";
import { authClient } from "@/lib/auth-client";
import type { CustomerAppointmentDetail } from "./appointment-detail-modal";

interface CancelAppointmentModalProps {
  appointment: CustomerAppointmentDetail | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccessToast: (msg: string) => void;
  onErrorToast: (msg: string) => void;
}

const QUICK_REASONS_VI = [
  "Bận công việc đột xuất",
  "Có vấn đề sức khỏe / Không thể tập",
  "Muốn đổi sang khung giờ khác",
  "Lý do cá nhân khác",
];

const QUICK_REASONS_EN = [
  "Unexpected work conflict",
  "Health issue / Unable to attend",
  "Would like to reschedule to another time",
  "Other personal reason",
];

export function CancelAppointmentModal({
  appointment,
  isOpen,
  onClose,
  onSuccessToast,
  onErrorToast,
}: CancelAppointmentModalProps) {
  const locale = useLocale();
  const isVi = locale !== "en";
  const quickReasons = isVi ? QUICK_REASONS_VI : QUICK_REASONS_EN;
  const queryClient = useQueryClient();
  const [reason, setReason] = useState<string>(
    quickReasons[0] ?? (isVi ? "Bận công việc đột xuất" : "Unexpected work conflict"),
  );
  const [customReason, setCustomReason] = useState<string>("");



  const { data: session } = authClient.useSession();
  const scope = `${session?.user.id ?? ""}:${appointment?.organizationId ?? ""}:${appointment?.id ?? ""}:${isOpen}`;
  const liveScope = useRef(scope);
  liveScope.current = scope;
  const intent = useRef<{ body: string; key: string } | null>(null);
  const controller = useRef<AbortController | null>(null);
  const busy = useRef(false);
  useEffect(() => {
    busy.current = false;
    return () => controller.current?.abort();
  }, [scope]);
  const cancelMutation = useMutation({
    mutationFn: async (attempt: {
      body: string;
      key: string;
      scope: string;
      request: AbortController;
    }) => {
      const res = await fetch("/api/customer/cancel", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": attempt.key,
        },
        body: attempt.body,
        signal: attempt.request.signal,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || (isVi ? "Hủy lịch hẹn thất bại" : "Failed to cancel appointment"));
      if (data.success !== true || data.status !== "CANCELLED")
        throw new Error(
          isVi
            ? "Chưa xác minh được kết quả hủy lịch. Vui lòng thử lại."
            : "Could not verify cancellation status. Please try again.",
        );
      return data as { success: true; status: "CANCELLED"; message?: string };
    },
    onSuccess: (data, attempt) => {
      if (attempt.request.signal.aborted || attempt.scope !== liveScope.current)
        return;
      intent.current = null;
      void queryClient.invalidateQueries({ queryKey: ["customer-bookings"] });
      onSuccessToast(data.message || (isVi ? "Lịch hẹn dịch vụ đã được hủy." : "Appointment has been cancelled."));
      onClose();
    },
    onError: (error: Error, attempt) => {
      if (
        !attempt.request.signal.aborted &&
        attempt.scope === liveScope.current
      )
        onErrorToast(error.message);
    },
    onSettled: (_data, _error, attempt) => {
      if (controller.current === attempt.request) {
        busy.current = false;
        controller.current = null;
      }
    },
  });
  function submit() {
    if (!appointment?.canCancel || busy.current || !session?.user.id) return;
    const body = JSON.stringify({
      appointmentId: appointment.id,
      organizationId: appointment.organizationId,
      reason: customReason.trim() || reason,
    });
    if (intent.current?.body !== body)
      intent.current = {
        body,
        key: `cancel_appointment_${crypto.randomUUID()}`,
      };
    const request = new AbortController();
    controller.current = request;
    busy.current = true;
    cancelMutation.mutate({ body, key: intent.current.key, scope, request });
  }

  if (!isOpen || !appointment) return null;

  return (
    <CustomerAppointmentDialog label={isVi ? "Xác nhận hủy lịch hẹn" : "Confirm appointment cancellation"} size="sm" onClose={onClose}>
      <div
        className="relative w-full max-w-md bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-3xl shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* ── HEADER ── */}
        <div className="px-6 py-5 border-b border-[var(--border-subtle)] flex items-center justify-between">
          <div className="flex items-center gap-2.5 text-[var(--state-danger-text)] font-bold text-base font-manrope">
            <WarningCircle size={22} weight="fill" />
            <span>{isVi ? "Xác nhận hủy lịch hẹn" : "Confirm appointment cancellation"}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer border-none bg-transparent"
          >
            <X size={18} />
          </button>
        </div>

        {/* ── BODY ── */}
        <div className="p-6 space-y-4 text-xs">
          <div className="p-3.5 rounded-2xl bg-[var(--bg-surface-muted)] border border-[var(--border-subtle)] space-y-1">
            <div className="font-bold text-[var(--text-primary)]">
              {appointment.title}
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">
              {isVi ? "Thời gian:" : "Time:"}{" "}
              {new Date(appointment.startAt).toLocaleString(isVi ? "vi-VN" : "en-US", {
                timeZone: appointment.timezone,
                weekday: "short",
                month: "numeric",
                day: "numeric",
                hour: "2-digit",
                minute: "2-digit",
              })}
            </div>
            {appointment.teacherName && (
              <div className="text-[11px] text-[var(--text-muted)]">
                {isVi ? "Huấn luyện viên:" : "Instructor:"} {appointment.teacherName}
              </div>
            )}
          </div>

          <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
            {isVi
              ? "Bạn có chắc chắn muốn hủy lịch hẹn này không? Sau khi hủy, thông báo cho Studio và Huấn luyện viên sẽ được đưa vào hàng đợi xử lý."
              : "Are you sure you want to cancel this appointment? Once cancelled, notifications to the Studio and Instructor will be queued."}
          </p>

          {/* Quick Reasons */}
          <div className="space-y-2">
            <label className="block font-semibold text-[var(--text-primary)]">
              {isVi ? "Lý do hủy hẹn:" : "Cancellation reason:"}
            </label>
            <div className="space-y-1.5">
              {quickReasons.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => {
                    setReason(r);
                    setCustomReason("");
                  }}
                  className={`w-full p-2.5 rounded-xl border text-left text-xs transition-all cursor-pointer ${
                    reason === r && !customReason
                      ? "border-[var(--brand-primary)] bg-[var(--brand-surface)] text-[var(--brand-text)] font-semibold"
                      : "border-[var(--border-default)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>

            <input
              maxLength={255}
              disabled={cancelMutation.isPending}
              type="text"
              value={customReason}
              onChange={(e) => setCustomReason(e.target.value)}
              placeholder={isVi ? "Hoặc nhập lý do cụ thể khác..." : "Or enter a custom reason..."}
              className="w-full px-3 py-2 rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-primary)] mt-2"
            />
          </div>
        </div>

        {/* ── FOOTER ACTIONS ── */}
        <div className="px-6 py-4 border-t border-[var(--border-subtle)] flex items-center justify-end gap-3 bg-[var(--bg-surface)]">
          <button
            type="button"
            onClick={onClose}
            disabled={cancelMutation.isPending}
            className="px-4 py-2.5 rounded-xl border border-[var(--border-default)] text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer bg-transparent"
          >
            {isVi ? "Giữ lại lịch" : "Keep appointment"}
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={cancelMutation.isPending || !appointment.canCancel}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[var(--state-danger-bg)] text-[var(--state-danger-text)] border border-[var(--state-danger-border)] hover:bg-red-100 text-xs font-bold transition-all cursor-pointer shadow-xs disabled:opacity-50"
          >
            {cancelMutation.isPending ? (
              <>
                <SpinnerGap size={14} className="animate-spin" />
                <span>{isVi ? "Đang xử lý hủy..." : "Cancelling..."}</span>
              </>
            ) : (
              <>
                <Trash size={14} />
                <span>{isVi ? "Xác nhận hủy" : "Confirm cancel"}</span>
              </>
            )}
          </button>
        </div>
      </div>
    </CustomerAppointmentDialog>
  );
}
