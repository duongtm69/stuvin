"use client";

/**
 * apps/web/app/customer/appointments/components/appointment-detail-modal.tsx
 *
 * Detailed View Modal for a customer appointment.
 * Displays instructor info, address, session notes, pricing, and cancel button.
 */

import { customerBookingStatusLabel } from "@stuvin/api-client";
import { formatMoney as formatStoredMoney } from "@/lib/money";
import { CustomerAppointmentDialog } from '@/components/appointments/customer-appointment-dialog';
import React from "react";
import { useLocale } from "next-intl";
import Image from "next/image";
import {
  X,
  CalendarBlank,
  Clock,
  User,
  MapPin,
  CurrencyCircleDollar,
  NotePencil,
  WarningCircle,
  Buildings,
  Trash,
} from "@phosphor-icons/react";

export interface CustomerAppointmentDetail {
  id: string;
  title: string;
  description?: string | null;
  status: string;
  displayStatus: string;
  timezone: string;
  canCancel: boolean;
  startAt: string;
  endAt?: string | null;
  durationMinutes?: number;
  priceAmount?: string | null;
  currency?: string | null;
  notes?: string | null;
  cancellationReason?: string | null;
  cancelledAt?: string | null;
  confirmedAt?: string | null;
  teacherId?: string | null;
  teacherName?: string | null;
  teacherAvatar?: string | null;
  teacherSpecialties?: string[];
  locationId?: string | null;
  locationName?: string | null;
  locationAddress?: string | null;
  roomId?: string | null;
  roomName?: string | null;
  organizationId?: string;
  studioName?: string | null;
  studioLogo?: string | null;
}

interface AppointmentDetailModalProps {
  appointment: CustomerAppointmentDetail | null;
  isOpen: boolean;
  onClose: () => void;
  onRequestCancel: (appointment: CustomerAppointmentDetail) => void;
}

export function AppointmentDetailModal({
  appointment,
  isOpen,
  onClose,
  onRequestCancel,
}: AppointmentDetailModalProps) {
  const locale = useLocale();
  const isVi = locale !== "en";

  if (!isOpen || !appointment) return null;

  const isCancelled =
    appointment.status.startsWith("CANCELLED") ||
    appointment.status === "DECLINED";
  const canCancel = appointment.canCancel;

  function formatMoney(amount?: string | null, currency?: string | null) {
    if (amount == null || !currency) return isVi ? "Chưa có thông tin giá" : "Price unavailable";
    return formatStoredMoney(amount, currency);
  }

  function renderStatusBadge(status: string) {
    return (
      <span className="inline-flex rounded-full border px-3 py-1 text-xs font-bold">
        {customerBookingStatusLabel(status)}
      </span>
    );
  }

  return (
    <CustomerAppointmentDialog label={isVi ? "Chi tiết lịch hẹn" : "Appointment details"} size="md" onClose={onClose}>
      <div
        className="relative w-full max-w-xl bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* ── HEADER ── */}
        <div className="px-6 py-5 border-b border-[var(--border-subtle)] flex items-start justify-between bg-[var(--bg-surface)]">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wide bg-[var(--brand-surface)] text-[var(--brand-text)] border border-[var(--border-subtle)]">
                {isVi ? "Lịch hẹn dịch vụ" : "Service appointment"}
              </span>
              {appointment.studioName && (
                <span className="text-xs text-[var(--text-muted)] flex items-center gap-1">
                  <Buildings size={13} /> {appointment.studioName} ·{" "}
                  {appointment.timezone}
                </span>
              )}
            </div>
            <h2 className="text-lg font-extrabold text-[var(--text-primary)] font-manrope">
              {appointment.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer border-none bg-transparent"
          >
            <X size={18} />
          </button>
        </div>

        {/* ── BODY ── */}
        <div className="p-6 overflow-y-auto space-y-5 text-xs">
          {/* Status Bar */}
          <div className="p-4 rounded-2xl bg-[var(--bg-surface-muted)] border border-[var(--border-subtle)] flex items-center justify-between">
            <span className="font-semibold text-[var(--text-secondary)]">
              {isVi ? "Trạng thái lịch hẹn" : "Appointment status"}
            </span>
            {renderStatusBadge(appointment.displayStatus)}
          </div>

          {/* Cancellation Notice (If cancelled or declined) */}
          {(appointment.cancellationReason || isCancelled) && (
            <div className="p-4 rounded-2xl bg-red-50/70 border border-red-200 text-red-800 space-y-1">
              <div className="flex items-center gap-1.5 font-bold text-xs">
                <WarningCircle size={15} weight="fill" />
                <span>{isVi ? "Lý do hủy / từ chối lịch:" : "Cancellation / decline reason:"}</span>
              </div>
              <p className="text-xs text-red-700 ml-5">
                {appointment.cancellationReason ||
                  (isVi ? "Lịch hẹn đã được hủy theo yêu cầu." : "This appointment was cancelled as requested.")}
              </p>
            </div>
          )}

          {/* Date & Time Info */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div className="p-3.5 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] space-y-1">
              <div className="flex items-center gap-1.5 text-[var(--brand-primary)] font-semibold text-[11px]">
                <CalendarBlank size={15} />
                <span>{isVi ? "Thời gian bắt đầu" : "Start time"}</span>
              </div>
              <div className="font-bold text-xs text-[var(--text-primary)]">
                {new Date(appointment.startAt).toLocaleString(isVi ? "vi-VN" : "en-US", {
                  timeZone: appointment.timezone,
                  weekday: "long",
                  year: "numeric",
                  month: "numeric",
                  day: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </div>
            </div>

            <div className="p-3.5 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] space-y-1">
              <div className="flex items-center gap-1.5 text-[var(--brand-primary)] font-semibold text-[11px]">
                <Clock size={15} />
                <span>{isVi ? "Thời lượng buổi tập" : "Session duration"}</span>
              </div>
              <div className="font-bold text-xs text-[var(--text-primary)]">
                {appointment.durationMinutes ??
                  Math.round(
                    (new Date(appointment.endAt!).getTime() -
                      new Date(appointment.startAt).getTime()) /
                      60000,
                  )}{" "}
                {isVi ? "phút" : "min"}
              </div>
            </div>
          </div>

          {/* Trainer Card */}
          <div className="p-4 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] space-y-2.5">
            <div className="flex items-center gap-1.5 text-[var(--text-muted)] font-semibold text-[11px]">
              <User size={14} />
              <span>{isVi ? "Huấn luyện viên phụ trách" : "Assigned instructor"}</span>
            </div>
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-full bg-[var(--brand-surface)] text-[var(--brand-primary)] flex items-center justify-center text-sm font-bold shrink-0 border border-[var(--border-subtle)] overflow-hidden">
                {appointment.teacherAvatar ? (
                    <Image
                    src={appointment.teacherAvatar}
                    alt={appointment.teacherName || (isVi ? "HLV" : "Instructor")}
                    unoptimized
                    width={44}
                    height={44}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  (appointment.teacherName || "H").charAt(0).toUpperCase()
                )}
              </div>
              <div className="space-y-0.5">
                <div className="font-bold text-sm text-[var(--text-primary)] font-manrope">
                  {appointment.teacherName || (isVi ? "Huấn luyện viên phụ trách" : "Assigned instructor")}
                </div>
                {appointment.teacherSpecialties &&
                  appointment.teacherSpecialties.length > 0 && (
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {isVi ? "Chuyên môn:" : "Specialties:"} {appointment.teacherSpecialties.join(", ")}
                    </div>
                  )}
              </div>
            </div>
          </div>

          {/* Location & Room */}
          <div className="p-4 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] space-y-1.5">
            <div className="flex items-center gap-1.5 text-[var(--text-muted)] font-semibold text-[11px]">
              <MapPin size={14} />
              <span>{isVi ? "Địa điểm tập luyện" : "Location"}</span>
            </div>
            <div className="font-bold text-xs text-[var(--text-primary)]">
              {appointment.locationName || "Studio"}
              {appointment.roomName ? ` — ${appointment.roomName}` : ""}
            </div>
            {appointment.locationAddress && (
              <p className="text-[11px] text-[var(--text-muted)] leading-relaxed">
                {appointment.locationAddress}
              </p>
            )}
          </div>

          {/* Price & Fee */}
          <div className="p-4 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-[var(--text-secondary)] font-semibold">
              <CurrencyCircleDollar
                size={15}
                className="text-[var(--brand-primary)]"
              />
              <span>{isVi ? "Chi phí buổi tập" : "Session fee"}</span>
            </div>
            <span className="font-extrabold text-sm text-[var(--brand-text)] font-manrope">
              {formatMoney(appointment.priceAmount, appointment.currency)}
            </span>
          </div>

          {/* Session Notes */}
          {appointment.notes && (
            <div className="p-4 rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] space-y-1.5">
              <div className="flex items-center gap-1.5 text-[var(--text-muted)] font-semibold text-[11px]">
                <NotePencil size={14} />
                <span>{isVi ? "Ghi chú của học viên" : "Customer notes"}</span>
              </div>
              <p className="text-xs text-[var(--text-primary)] italic leading-relaxed">
                &ldquo;{appointment.notes}&rdquo;
              </p>
            </div>
          )}
        </div>

        {/* ── FOOTER ACTIONS ── */}
        <div className="px-6 py-4 border-t border-[var(--border-subtle)] flex items-center justify-between gap-3 bg-[var(--bg-surface)]">
          {canCancel ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onRequestCancel(appointment);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[var(--state-danger-border)] text-[var(--state-danger-text)] hover:bg-[var(--state-danger-bg)] text-xs font-bold transition-all cursor-pointer bg-transparent"
            >
              <Trash size={14} />
              <span>{isVi ? "Hủy lịch hẹn này" : "Cancel this appointment"}</span>
            </button>
          ) : (
            <div />
          )}

          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2.5 rounded-xl bg-[var(--bg-surface-muted)] hover:bg-[var(--border-default)] text-xs font-bold text-[var(--text-primary)] transition-colors cursor-pointer border-none"
          >
            {isVi ? "Đóng" : "Close"}
          </button>
        </div>
      </div>
    </CustomerAppointmentDialog>
  );
}
