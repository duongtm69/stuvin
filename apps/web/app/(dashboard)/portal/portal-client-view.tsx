"use client";

import React, { useState, useEffect, useRef } from "react";
import { useLocale } from "next-intl";
import { authClient } from "@/lib/auth-client";

interface Dependent {
  studentId: string;
  studentName: string;
  relationshipType: string;
}

interface PortalProfile {
  customerProfileId: string;
  fullName: string;
  email: string;
  phone: string | null;
  accessRole: string;
  studentId: string | null;
  studentName: string | null;
  dependents: Dependent[];
}

interface EntitlementSummary {
  id: string;
  offeringId: string;
  offeringName: string;
  offeringType: string;
  status: string;
  remainingCredits: number;
  initialCredits: number;
  validUntil: string | null;
}

interface ClassEnrollment {
  id: string;
  studentId: string;
  studentName: string;
  scheduleId: string;
  className: string;
  teacherName?: string;
  roomName?: string;
  startAt: string;
  endAt: string;
  status: string;
}

interface AppointmentBooking {
  id: string;
  offeringName: string;
  teacherName?: string;
  locationName: string;
  roomName?: string;
  startAt: string;
  endAt: string;
  status: string;
  priceAmount: number;
  currency: string;
}

interface InvoiceItem {
  id: string;
  invoiceNumber: string;
  description: string;
  amount: number;
  currency: string;
  status: string;
  dueAt: string | null;
  paidAt: string | null;
}

interface CheckoutSessionData {
  id: string;
  sessionType: string;
  totalAmount: number;
  currency: string;
}

export function PortalClientView() {
  const locale = useLocale();
  const isVi = locale !== "en";
  const numberLocale = isVi ? "vi-VN" : "en-US";

  const [profile, setProfile] = useState<PortalProfile | null>(null);
  const [selectedStudentId, setSelectedStudentId] = useState<string>("");
  const [entitlements, setEntitlements] = useState<EntitlementSummary[]>([]);
  const [enrollments, setEnrollments] = useState<ClassEnrollment[]>([]);
  const [appointments, setAppointments] = useState<AppointmentBooking[]>([]);
  const [invoices, setInvoices] = useState<InvoiceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Booking states
  const [isBookingClass, setIsBookingClass] = useState(false);

  // Checkout states
  const [checkoutModalOpen, setCheckoutModalOpen] = useState(false);
  const [checkoutSession, setCheckoutSession] =
    useState<CheckoutSessionData | null>(null);
  const [isProcessingCheckout, setIsProcessingCheckout] = useState(false);

  function formatStatusLabel(status: string): string {
    switch (status) {
      case "CONFIRMED":
      case "ENROLLED":
        return isVi ? "Đã xác nhận" : "Confirmed";
      case "ATTENDED":
      case "CHECKED_IN":
        return isVi ? "Đã điểm danh" : "Attended";
      case "HELD":
        return isVi ? "Đang giữ chỗ" : "Held";
      case "CANCELLED":
      case "CANCELLED_EARLY":
      case "CANCELLED_LATE":
        return isVi ? "Đã hủy" : "Cancelled";
      case "WAITLISTED":
        return isVi ? "Danh sách chờ" : "Waitlisted";
      case "PAID":
        return isVi ? "Đã thanh toán" : "Paid";
      case "PENDING":
      case "UNPAID":
        return isVi ? "Chờ thanh toán" : "Pending";
      case "OVERDUE":
        return isVi ? "Quá hạn" : "Overdue";
      case "VOID":
        return isVi ? "Đã hủy bỏ" : "Void";
      default:
        return status;
    }
  }

  function formatSessionType(sessionType: string): string {
    switch (sessionType) {
      case "MEMBERSHIP_OR_PACK":
        return isVi ? "Gói hội viên / Thẻ tập" : "Membership / Class Pack";
      case "CLASS_BOOKING":
        return isVi ? "Đặt chỗ lớp học" : "Class Booking";
      case "APPOINTMENT":
        return isVi ? "Lịch hẹn riêng" : "Private Appointment";
      default:
        return sessionType;
    }
  }

  // Load initial portal profile
  useEffect(() => {
    fetchProfile();
  }, []);

  async function fetchProfile() {
    try {
      setLoading(true);
      const res = await fetch("/api/portal/me");
      if (res.ok) {
        const json = await res.json();
        const prof = json.data as PortalProfile;
        setProfile(prof);
        if (prof.studentId) {
          setSelectedStudentId(prof.studentId);
        } else if (prof.dependents.length > 0 && prof.dependents[0]) {
          setSelectedStudentId(prof.dependents[0].studentId);
        }
        await loadData(prof.customerProfileId);
      } else {
        const errJson = await res.json().catch(() => ({}));
        setActionError(
          errJson.error ||
            (isVi
              ? "Không thể tải hồ sơ khách hàng"
              : "Failed to load customer profile"),
        );
      }
    } catch {
      setActionError(
        isVi
          ? "Lỗi kết nối mạng khi tải hồ sơ cổng hội viên"
          : "Network error loading portal profile",
      );
    } finally {
      setLoading(false);
    }
  }

  async function loadData(customerProfileId: string) {
    try {
      const [mRes, bRes, iRes] = await Promise.all([
        fetch(`/api/portal/memberships?customerProfileId=${customerProfileId}`),
        fetch(`/api/portal/bookings?customerProfileId=${customerProfileId}`),
        fetch(`/api/portal/invoices?customerProfileId=${customerProfileId}`),
      ]);

      if (mRes.ok) {
        const mJson = await mRes.json();
        setEntitlements(mJson.data.entitlements || []);
      }
      if (bRes.ok) {
        const bJson = await bRes.json();
        setEnrollments(bJson.data.classEnrollments || []);
        setAppointments(bJson.data.appointments || []);
      }
      if (iRes.ok) {
        const iJson = await iRes.json();
        setInvoices(iJson.data.invoices || []);
      }
    } catch {
      // Ignored for graceful degradation
    }
  }

  async function handleBookClass(scheduleId: string) {
    if (!profile) return;
    try {
      setIsBookingClass(true);
      setActionError(null);
      setActionSuccess(null);

      const res = await fetch("/api/portal/bookings/classes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerProfileId: profile.customerProfileId,
          studentId: selectedStudentId || profile.studentId,
          classScheduleId: scheduleId,
          useCredit: true,
          idempotencyKey: `cls_book_${Date.now()}`,
        }),
      });

      if (!res.ok) {
        const errJson = await res.json();
        throw new Error(
          errJson.error ||
            (isVi ? "Không thể đặt chỗ lớp học" : "Failed to book class"),
        );
      }

      setActionSuccess(
        isVi ? "Đặt chỗ lớp học thành công!" : "Class booked successfully!",
      );
      await loadData(profile.customerProfileId);
    } catch (err: unknown) {
      setActionError(
        err instanceof Error
          ? err.message
          : isVi
            ? "Không thể đặt chỗ lớp học"
            : "Failed to book class",
      );
    } finally {
      setIsBookingClass(false);
    }
  }

  const cancellationAttempts = useRef(new Map<string, string>());
  const cancellationBusy = useRef(false);
  const cancellationController = useRef<AbortController | null>(null);
  const { data: actorSession } = authClient.useSession();
  const cancellationScope = `${actorSession?.user.id ?? ""}:${profile?.customerProfileId ?? ""}`;
  const currentCancellationScope = useRef(cancellationScope);
  currentCancellationScope.current = cancellationScope;
  useEffect(() => {
    cancellationBusy.current = false;
    return () => cancellationController.current?.abort();
  }, [cancellationScope]);
  async function handleCancelBooking(
    bookingType: "CLASS_ENROLLMENT" | "APPOINTMENT",
    bookingId: string,
  ) {
    if (!profile || !actorSession?.user.id || cancellationBusy.current) return;
    cancellationBusy.current = true;
    const scope = cancellationScope;
    const request = new AbortController();
    cancellationController.current = request;
    const intent = `${scope}:${bookingType}:${bookingId}`;
    const key =
      cancellationAttempts.current.get(intent) ??
      `portal_cancel_${crypto.randomUUID()}`;
    cancellationAttempts.current.set(intent, key);
    try {
      setActionError(null);
      setActionSuccess(null);

      const res = await fetch("/api/portal/bookings/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": key },
        signal: request.signal,
        body: JSON.stringify({
          customerProfileId: profile.customerProfileId,
          bookingType,
          bookingId,
          reason: "Cancelled via customer portal",
        }),
      });

      const result = await res.json();
      if (!res.ok)
        throw new Error(
          result.error ||
            (isVi ? "Không thể hủy đặt chỗ" : "Failed to cancel booking"),
        );
      if (
        !result.data ||
        !["CANCELLED", "CANCELLED_EARLY", "CANCELLED_LATE"].includes(
          result.data.status,
        )
      )
        throw new Error(
          isVi
            ? "Không thể xác minh kết quả hủy đặt chỗ. Vui lòng thử lại yêu cầu này."
            : "Could not verify the cancellation result. Retry this request.",
        );
      if (request.signal.aborted || scope !== currentCancellationScope.current)
        return;

      cancellationAttempts.current.delete(intent);
      setActionSuccess(
        isVi
          ? "Đã hủy đặt chỗ. Mọi điều chỉnh lượt tập được áp dụng theo chính sách của studio."
          : "Booking cancelled. Any credit adjustment follows the studio policy.",
      );
      await loadData(profile.customerProfileId);
    } catch (err: unknown) {
      if (!request.signal.aborted && scope === currentCancellationScope.current)
        setActionError(
          err instanceof Error
            ? err.message
            : isVi
              ? "Không thể hủy đặt chỗ"
              : "Failed to cancel booking",
        );
    } finally {
      if (cancellationController.current === request) {
        cancellationBusy.current = false;
        cancellationController.current = null;
      }
    }
  }

  async function handleStartCheckout(offeringId: string) {
    if (!profile) return;
    try {
      setIsProcessingCheckout(true);
      setActionError(null);
      setActionSuccess(null);

      const res = await fetch("/api/portal/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerProfileId: profile.customerProfileId,
          studentId: selectedStudentId || profile.studentId,
          sessionType: "MEMBERSHIP_OR_PACK",
          offeringId,
          idempotencyKey: `chk_init_${Date.now()}`,
        }),
      });

      if (!res.ok) {
        const errJson = await res.json();
        throw new Error(
          errJson.error ||
            (isVi
              ? "Không thể khởi tạo phiên thanh toán"
              : "Failed to initiate checkout"),
        );
      }

      const json = await res.json();
      setCheckoutSession(json.data as CheckoutSessionData);
      setCheckoutModalOpen(true);
    } catch (err: unknown) {
      setActionError(
        err instanceof Error
          ? err.message
          : isVi
            ? "Không thể khởi tạo phiên thanh toán"
            : "Failed to initiate checkout",
      );
    } finally {
      setIsProcessingCheckout(false);
    }
  }

  async function handleConfirmCheckout() {
    if (!profile || !checkoutSession) return;
    try {
      setIsProcessingCheckout(true);
      setActionError(null);

      const res = await fetch(
        `/api/portal/checkout/${checkoutSession.id}/confirm`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            paymentProvider: "SEPAY",
            providerReference: `TXN-${Date.now()}`,
            idempotencyKey: `conf_${Date.now()}`,
          }),
        },
      );

      if (!res.ok) {
        const errJson = await res.json();
        throw new Error(
          errJson.error ||
            (isVi
              ? "Không thể xác nhận thanh toán"
              : "Failed to confirm checkout"),
        );
      }

      setActionSuccess(
        isVi
          ? "Đã xác nhận thanh toán! Gói tập / thẻ hội viên mới đã được kích hoạt."
          : "Payment confirmed! New pack / membership activated.",
      );
      setCheckoutModalOpen(false);
      setCheckoutSession(null);
      await loadData(profile.customerProfileId);
    } catch (err: unknown) {
      setActionError(
        err instanceof Error
          ? err.message
          : isVi
            ? "Không thể xác nhận thanh toán"
            : "Failed to confirm checkout",
      );
    } finally {
      setIsProcessingCheckout(false);
    }
  }

  if (loading) {
    return (
      <div
        id="portal-loading-view"
        className="flex items-center justify-center p-12 text-[var(--text-muted)] text-sm"
      >
        <span className="animate-spin mr-2">⏳</span>{" "}
        {isVi ? "Đang tải cổng hội viên..." : "Loading customer portal..."}
      </div>
    );
  }

  if (!profile) {
    return (
      <div
        id="portal-unauthorized-view"
        className="rounded-lg border border-[var(--state-danger-border)] bg-[var(--state-danger-bg)] p-6 text-[var(--state-danger-text)]"
      >
        <h3 className="font-semibold text-base">
          {isVi ? "Không có quyền truy cập Cổng hội viên" : "Portal Access Denied"}
        </h3>
        <p className="text-sm mt-1">
          {actionError ||
            (isVi
              ? "Tài khoản này chưa được liên kết với hồ sơ khách hàng nào."
              : "No customer profile is linked to this account.")}
        </p>
      </div>
    );
  }

  const totalRemainingCredits = entitlements.reduce(
    (sum, e) => sum + e.remainingCredits,
    0,
  );

  return (
    <div id="customer-portal-container" className="flex flex-col gap-6">
      {/* Alert Notifications */}
      {actionSuccess && (
        <div
          id="portal-success-alert"
          className="rounded-md bg-[var(--state-success-bg)] border border-[var(--state-success-border)] p-4 text-sm font-medium text-[var(--state-success-text)] flex justify-between items-center"
        >
          <span>{actionSuccess}</span>
          <button
            onClick={() => setActionSuccess(null)}
            aria-label={isVi ? "Đóng thông báo" : "Dismiss notification"}
            className="text-[var(--state-success-text)] hover:opacity-80"
          >
            ✕
          </button>
        </div>
      )}
      {actionError && (
        <div
          id="portal-error-alert"
          className="rounded-md bg-[var(--state-danger-bg)] border border-[var(--state-danger-border)] p-4 text-sm font-medium text-[var(--state-danger-text)] flex justify-between items-center"
        >
          <span>{actionError}</span>
          <button
            onClick={() => setActionError(null)}
            aria-label={isVi ? "Đóng thông báo" : "Dismiss notification"}
            className="text-[var(--state-danger-text)] hover:opacity-80"
          >
            ✕
          </button>
        </div>
      )}

      {/* Profile & Dependent Switcher Header */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div
          id="portal-profile-card"
          className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-sm flex flex-col justify-between"
        >
          <div>
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {isVi ? "Hồ sơ khách hàng" : "Customer Profile"}
              </span>
              <span className="rounded-md bg-[var(--state-info-bg)] px-2 py-0.5 text-xs font-medium text-[var(--state-info-text)]">
                {profile.accessRole}
              </span>
            </div>
            <h2
              id="portal-profile-name"
              className="text-lg font-bold text-[var(--text-primary)] mt-2"
            >
              {profile.fullName}
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              {profile.email} {profile.phone ? `• ${profile.phone}` : ""}
            </p>
          </div>

          {/* Dependent selector if guardian */}
          {profile.dependents.length > 0 && (
            <div className="mt-4 pt-4 border-t border-[var(--border-subtle)]">
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                {isVi ? "Đặt lịch cho:" : "Booking on behalf of:"}
              </label>
              <select
                id="portal-student-select"
                value={selectedStudentId}
                onChange={(e) => setSelectedStudentId(e.target.value)}
                className="w-full rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-3 py-1.5 text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {profile.studentId && (
                  <option value={profile.studentId}>
                    {isVi ? "Bản thân" : "Self"} (
                    {profile.studentName || profile.fullName})
                  </option>
                )}
                {profile.dependents.map((dep) => (
                  <option key={dep.studentId} value={dep.studentId}>
                    {dep.studentName} ({dep.relationshipType})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Credit & Membership Summary */}
        <div
          id="portal-credits-card"
          className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-sm flex flex-col justify-between"
        >
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {isVi ? "Số buổi học khả dụng" : "Available Class Credits"}
            </span>
            <div className="flex items-baseline gap-2 mt-2">
              <span
                id="portal-credit-count"
                className="text-3xl font-extrabold text-[var(--text-primary)]"
              >
                {totalRemainingCredits}
              </span>
              <span className="text-sm font-medium text-[var(--text-muted)]">
                {isVi ? "lượt đang hoạt động" : "credits active"}
              </span>
            </div>
          </div>
          <div className="flex gap-2 mt-4">
            <button
              id="portal-buy-pack-btn"
              onClick={() => handleStartCheckout("pack_10_classes")}
              disabled={isProcessingCheckout}
              className="flex-1 rounded-md bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-700 transition-colors shadow-sm disabled:opacity-50"
            >
              {isVi ? "+ Mua gói buổi học" : "+ Buy Class Pack"}
            </button>
          </div>
        </div>

        {/* Quick Booking Action */}
        <div
          id="portal-quick-actions-card"
          className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-sm flex flex-col justify-between"
        >
          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              {isVi ? "Thao tác tự phục vụ" : "Self-Service Actions"}
            </span>
            <p className="text-xs text-[var(--text-secondary)] mt-2">
              {isVi
                ? "Giữ chỗ trong các buổi học nhóm sắp diễn ra hoặc đặt lịch tập riêng 1-1 với huấn luyện viên."
                : "Reserve your spot in upcoming group sessions or schedule a 1-on-1 private appointment with an instructor."}
            </p>
          </div>
          <div className="flex gap-2 mt-4">
            <button
              id="portal-quick-book-class-btn"
              onClick={() => handleBookClass("sch_morning_yoga")}
              disabled={isBookingClass}
              className="flex-1 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors"
            >
              {isVi ? "Đặt nhanh lớp buổi sáng" : "Quick Book Morning Class"}
            </button>
          </div>
        </div>
      </div>

      {/* Tabs: Active Bookings & History */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Class Enrollments */}
        <div
          id="portal-class-bookings-view"
          className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-sm flex flex-col gap-4"
        >
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
            <h3 className="font-semibold text-[var(--text-primary)]">
              {isVi ? "Lớp học đã đặt" : "Your Class Bookings"}
            </h3>
            <span className="text-xs font-medium text-[var(--text-muted)]">
              {enrollments.length} {isVi ? "đã đăng ký" : "enrolled"}
            </span>
          </div>

          {enrollments.length === 0 ? (
            <div className="text-center py-8 text-[var(--text-muted)] text-sm">
              {isVi
                ? "Chưa có lớp học nào đang được đặt."
                : "No active class bookings found."}
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {enrollments.map((enr) => (
                <div
                  key={enr.id}
                  className="py-3 flex items-center justify-between"
                >
                  <div>
                    <div className="font-medium text-[var(--text-primary)] text-sm">
                      {enr.className}
                    </div>
                    <div className="text-xs text-[var(--text-muted)]">
                      {enr.studentName} •{" "}
                      {new Date(enr.startAt).toLocaleString(numberLocale)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="rounded-full bg-[var(--state-success-bg)] px-2 py-0.5 text-xs font-medium text-[var(--state-success-text)]">
                      {formatStatusLabel(enr.status)}
                    </span>
                    <button
                      onClick={() =>
                        handleCancelBooking("CLASS_ENROLLMENT", enr.id)
                      }
                      className="text-xs text-[var(--state-danger-text)] hover:opacity-80 font-medium px-2 py-1"
                    >
                      {isVi ? "Hủy" : "Cancel"}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Appointments */}
        <div
          id="portal-appointments-view"
          className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-sm flex flex-col gap-4"
        >
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
            <h3 className="font-semibold text-[var(--text-primary)]">
              {isVi ? "Lịch hẹn riêng" : "Private Appointments"}
            </h3>
            <span className="text-xs font-medium text-[var(--text-muted)]">
              {appointments.length} {isVi ? "đã lên lịch" : "scheduled"}
            </span>
          </div>

          {appointments.length === 0 ? (
            <div className="text-center py-8 text-[var(--text-muted)] text-sm">
              {isVi
                ? "Chưa có lịch hẹn riêng nào."
                : "No appointment bookings found."}
            </div>
          ) : (
            <div className="divide-y divide-[var(--border-subtle)]">
              {appointments.map((apt) => (
                <div
                  key={apt.id}
                  className="py-3 flex items-center justify-between"
                >
                  <div>
                    <div className="font-medium text-[var(--text-primary)] text-sm">
                      {apt.offeringName}
                    </div>
                    <div className="text-xs text-[var(--text-muted)]">
                      {apt.teacherName
                        ? `${isVi ? "HLV" : "Instructor"}: ${apt.teacherName} • `
                        : ""}
                      {apt.locationName} •{" "}
                      {new Date(apt.startAt).toLocaleString(numberLocale)}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                        apt.status === "HELD"
                          ? "bg-[var(--state-warning-bg)] text-[var(--state-warning-text)]"
                          : "bg-[var(--state-success-bg)] text-[var(--state-success-text)]"
                      }`}
                    >
                      {formatStatusLabel(apt.status)}
                    </span>
                    <button
                      onClick={() => handleCancelBooking("APPOINTMENT", apt.id)}
                      className="text-xs text-[var(--state-danger-text)] hover:opacity-80 font-medium px-2 py-1"
                    >
                      {isVi ? "Hủy" : "Cancel"}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Invoices & Payment Ledger */}
      <div
        id="portal-invoices-view"
        className="rounded-xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-6 shadow-sm flex flex-col gap-4"
      >
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
          <h3 className="font-semibold text-[var(--text-primary)]">
            {isVi ? "Lịch sử thanh toán & Hóa đơn" : "Payment & Invoice History"}
          </h3>
          <span className="text-xs font-medium text-[var(--text-muted)]">
            {invoices.length} {isVi ? "bản ghi" : "records"}
          </span>
        </div>

        {invoices.length === 0 ? (
          <div className="text-center py-6 text-[var(--text-muted)] text-sm">
            {isVi ? "Chưa có lịch sử giao dịch nào." : "No transaction records found."}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs text-[var(--text-secondary)]">
              <thead className="bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] font-semibold uppercase tracking-wider">
                <tr>
                  <th className="p-3">{isVi ? "Số hóa đơn" : "Invoice #"}</th>
                  <th className="p-3">{isVi ? "Mô tả" : "Description"}</th>
                  <th className="p-3">{isVi ? "Số tiền" : "Amount"}</th>
                  <th className="p-3">{isVi ? "Trạng thái" : "Status"}</th>
                  <th className="p-3">{isVi ? "Ngày" : "Date"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {invoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-[var(--bg-surface-hover)]">
                    <td className="p-3 font-mono font-medium text-[var(--text-primary)]">
                      {inv.invoiceNumber}
                    </td>
                    <td className="p-3">{inv.description}</td>
                    <td className="p-3 font-semibold text-[var(--text-primary)]">
                      {inv.amount.toLocaleString(numberLocale)} {inv.currency}
                    </td>
                    <td className="p-3">
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                          inv.status === "PAID"
                            ? "bg-[var(--state-success-bg)] text-[var(--state-success-text)]"
                            : "bg-[var(--state-warning-bg)] text-[var(--state-warning-text)]"
                        }`}
                      >
                        {formatStatusLabel(inv.status)}
                      </span>
                    </td>
                    <td className="p-3 text-[var(--text-muted)]">
                      {inv.paidAt
                        ? new Date(inv.paidAt).toLocaleDateString(numberLocale)
                        : inv.dueAt
                          ? new Date(inv.dueAt).toLocaleDateString(numberLocale)
                          : "-"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Checkout Session Modal */}
      {checkoutModalOpen && checkoutSession && (
        <div
          id="portal-checkout-modal"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
        >
          <div className="w-full max-w-md rounded-xl bg-[var(--bg-surface)] p-6 shadow-2xl border border-[var(--border-default)] flex flex-col gap-4">
            <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
              <h3 className="font-bold text-[var(--text-primary)] text-lg">
                {isVi ? "Xác nhận & Thanh toán" : "Confirm Checkout & Pay"}
              </h3>
              <button
                onClick={() => setCheckoutModalOpen(false)}
                aria-label={isVi ? "Đóng" : "Close"}
                className="text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              >
                ✕
              </button>
            </div>

            <div className="rounded-lg bg-[var(--bg-surface-muted)] p-4 border border-[var(--border-subtle)] text-sm flex flex-col gap-2">
              <div className="flex justify-between text-[var(--text-secondary)]">
                <span>{isVi ? "Loại giao dịch:" : "Session Type:"}</span>
                <span className="font-semibold text-[var(--text-primary)]">
                  {formatSessionType(checkoutSession.sessionType)}
                </span>
              </div>
              <div className="flex justify-between text-[var(--text-secondary)]">
                <span>{isVi ? "Tổng tiền:" : "Total Amount:"}</span>
                <span className="font-bold text-[var(--state-info-text)] text-base">
                  {Number(checkoutSession.totalAmount).toLocaleString(
                    numberLocale,
                  )}{" "}
                  {checkoutSession.currency}
                </span>
              </div>
              <div className="flex justify-between text-[var(--text-secondary)]">
                <span>{isVi ? "Phương thức thanh toán:" : "Payment Method:"}</span>
                <span className="font-medium text-[var(--text-primary)]">
                  {isVi
                    ? "VietQR / Chuyển khoản ngân hàng (SePay)"
                    : "VietQR / Bank Transfer (SePay)"}
                </span>
              </div>
            </div>

            <div className="flex gap-3 mt-2">
              <button
                id="portal-cancel-checkout-btn"
                onClick={() => setCheckoutModalOpen(false)}
                className="flex-1 rounded-md border border-[var(--border-default)] bg-[var(--bg-surface)] px-4 py-2 text-sm font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors"
              >
                {isVi ? "Hủy" : "Cancel"}
              </button>
              <button
                id="portal-confirm-pay-btn"
                onClick={handleConfirmCheckout}
                disabled={isProcessingCheckout}
                className="flex-1 rounded-md bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-700 transition-colors disabled:opacity-50"
              >
                {isProcessingCheckout
                  ? isVi
                    ? "Đang xử lý..."
                    : "Processing..."
                  : isVi
                    ? "Xác nhận & Kích hoạt"
                    : "Confirm & Activate"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
