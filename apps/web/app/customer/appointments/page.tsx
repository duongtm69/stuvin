"use client";

/**
 * apps/web/app/customer/appointments/page.tsx
 *
 * Customer Appointments — authenticated bookings and service requests.
 * Features:
 * - Service appointment booking modal (Studio, Service, Coach, Location, Date, Time, Notes).
 * - Full appointment details modal (Coach bio, Location address, pricing, notes).
 * - Cancellation modal with policy reminders, reason input, and dual notifications.
 * - Filter tabs: All, Upcoming, Completed, Cancelled.
 * - Bilingual support (Vietnamese & English via next-intl).
 * - Zero mock data.
 */

import React, { useEffect, useState } from "react";
import { useQuery, useInfiniteQuery } from "@tanstack/react-query";
import {
  customerBookingStatusLabel,
  type CustomerBookingsPage,
} from "@stuvin/api-client";
import { useTranslations, useLocale } from "next-intl";
import {
  UserFocus,
  Clock,
  MapPin,
  CheckCircle,
  SpinnerGap,
  Plus,
  X,
  Buildings,
  CurrencyCircleDollar,
  Eye,
  Trash,
} from "@phosphor-icons/react";
import { CustomerBookNowStudios } from "@/components/customer/customer-book-now-studios";
import { CustomerAppDownloadBanner } from "@/components/customer/customer-app-download-banner";
import { RequestAppointmentModal } from "./components/request-appointment-modal";
import {
  AppointmentDetailModal,
  type CustomerAppointmentDetail,
} from "./components/appointment-detail-modal";
import { CancelAppointmentModal } from "./components/cancel-appointment-modal";
import { authClient } from "@/lib/auth-client";
import { CustomerAppointmentPurchase } from '@/components/appointments/customer-appointment-purchase';
import { formatMoney as formatStoredMoney } from "@/lib/money";

type FilterTab = "all" | "upcoming" | "completed" | "cancelled";

export default function CustomerAppointmentsPage() {
  const { data, isPending } = authClient.useSession();
  const locale = useLocale();
  if (isPending) return <p role="status">{locale === 'en' ? 'Checking your session…' : 'Đang kiểm tra phiên đăng nhập…'}</p>;
  if (!data) return <p role="alert">{locale === 'en' ? 'Please sign in again to view your appointments.' : 'Vui lòng đăng nhập lại để xem lịch hẹn của bạn.'}</p>;
  const actorScope = JSON.stringify([data.user.id, data.session.id]);
  return <CustomerAppointmentsContent key={actorScope} actorId={data.user.id} actorSessionId={data.session.id} actorScope={actorScope} />;
}

function CustomerAppointmentsContent({ actorId, actorSessionId, actorScope }: { actorId: string; actorSessionId:string; actorScope: string }) {
  const t = useTranslations("customerAppointments");
  const locale = useLocale();
  const [paymentId,setPaymentId]=useState<string|null>(null);

  // Modals state
  const [isRequestModalOpen, setIsRequestModalOpen] = useState(false);
  const [selectedDetailAppointment, setSelectedDetailAppointment] =
    useState<CustomerAppointmentDetail | null>(null);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [selectedCancelAppointment, setSelectedCancelAppointment] =
    useState<CustomerAppointmentDetail | null>(null);
  const [isCancelModalOpen, setIsCancelModalOpen] = useState(false);

  // Filter & toast state
  const [activeTab, setActiveTab] = useState<FilterTab>("all");
  const [toast, setToast] = useState<{
    message: string;
    type: "success" | "error";
  } | null>(null);

  function showToast(message: string, type: "success" | "error" = "success") {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4500);
  }

  const [selectedStudioId, setSelectedStudioId] = useState<string>("all");

  // Fetch customer's enrolled studios
  const {
    data: studiosData,
    error: studiosError,
    refetch: reloadStudios,
  } = useQuery<{
    studios: Array<{ id: string; name: string; slug: string }>;
  }>({
    queryKey: ["customer-studios", actorScope],
    enabled: Boolean(actorId),
    queryFn: async ({ signal }) => {
      const res = await fetch("/api/customer/studios", { signal });
      if (!res.ok) throw new Error("Không thể tải studio. Vui lòng thử lại.");
      return res.json();
    },
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });
  const studios = studiosData?.studios || [];

  // Each page is scoped and authorized by the server; an error remains actionable.
  const {
    data: bookingsData,
    isLoading,
    error: bookingsError,
    refetch: reloadBookings,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: [
      "customer-bookings",
      selectedStudioId,
      "APPOINTMENT",
      "cursor-v1",
      actorScope,
    ],
    enabled: Boolean(actorId),
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam, signal }): Promise<CustomerBookingsPage> => {
      const params = new URLSearchParams({ type: "APPOINTMENT" });
      if (selectedStudioId !== "all")
        params.set("organizationId", selectedStudioId);
      if (pageParam) params.set("cursor", pageParam);
      const res = await fetch(`/api/customer/bookings?${params}`, { signal });
      if (!res.ok) throw new Error("Không thể tải lịch hẹn. Vui lòng thử lại.");
      return res.json();
    },
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    retry: false,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });
  const appointments =
    bookingsData?.pages.flatMap((page) => page.bookings) ?? [];
  const paymentAppointment=bookingsError?null:appointments.find(row=>row.id===paymentId)??null;
  useEffect(() => {
    if (bookingsError) {
      setSelectedDetailAppointment(null);
      setSelectedCancelAppointment(null);
      setIsDetailModalOpen(false);
      setIsCancelModalOpen(false);
    }
  }, [bookingsError]);
  // Resolve open dialogs from the current authorized page, not a saved row snapshot.
  const detailAppointment = bookingsError
    ? null
    : (appointments.find((row) => row.id === selectedDetailAppointment?.id) ??
      null);
  const cancelAppointment = bookingsError
    ? null
    : (appointments.find(
        (row) => row.id === selectedCancelAppointment?.id && row.canCancel,
      ) ?? null);
  const upcomingAppointments = appointments.filter((a) => a.isUpcoming);
  const completedAppointments = appointments.filter(
    (a) => a.status === "COMPLETED",
  );
  const cancelledAppointments = appointments.filter(
    (a) => a.status.startsWith("CANCELLED") || a.status === "DECLINED",
  );

  const displayedAppointments = (() => {
    switch (activeTab) {
      case "upcoming":
        return upcomingAppointments;
      case "completed":
        return completedAppointments;
      case "cancelled":
        return cancelledAppointments;
      case "all":
      default:
        return appointments;
    }
  })();

  function formatMoney(amount: string | null, currency: string | null) {
    if (amount === null || !currency) return null;
    return formatStoredMoney(amount, currency, locale);
  }

  function renderStatusBadge(status: string) {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full border border-[var(--border-default)]">
        {customerBookingStatusLabel(status, locale)}
      </span>
    );
  }

  return (
    <div className="space-y-6 font-inter max-w-4xl mx-auto pb-16">
      {studiosError && (
        <div role="alert" className="rounded-xl border p-3 text-sm">
          {studiosError.message}
          <button
            type="button"
            onClick={() => void reloadStudios()}
            className="ml-3 underline"
          >
            Thử lại studio
          </button>
        </div>
      )}
      {/* ── 1. HEADER ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-extrabold text-[var(--text-primary)] tracking-tight font-manrope">
            {t("title")}
          </h1>
          <p className="text-xs text-[var(--text-muted)] mt-0.5">
            {t("subtitle")}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsRequestModalOpen(true)}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white text-xs font-bold transition-all shadow-xs cursor-pointer border-none self-start sm:self-auto"
        >
          <Plus size={15} weight="bold" />
          <span>{t("requestSession")}</span>
        </button>
      </div>

      <button type="button" onClick={() => setIsRequestModalOpen(true)} className="self-start text-xs underline text-[var(--text-secondary)]">
        Kiểm tra yêu cầu đặt lịch đã gửi
      </button>

      {/* Toast Alert */}
      {toast && (
        <div
          className={`p-3.5 rounded-xl text-xs font-semibold flex items-center justify-between shadow-sm animate-in fade-in duration-150 ${
            toast.type === "success"
              ? "bg-[var(--state-success-bg)] text-[var(--state-success-text)] border border-[var(--state-success-border)]"
              : "bg-[var(--state-danger-bg)] text-[var(--state-danger-text)] border border-[var(--state-danger-border)]"
          }`}
        >
          <div className="flex items-center gap-2">
            <CheckCircle size={16} weight="fill" />
            <span>{toast.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="cursor-pointer bg-transparent border-none text-current"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* ── STUVIN PARITY: BOOK NOW STUDIOS & APP DOWNLOAD BANNER ── */}
      <CustomerBookNowStudios />
      <CustomerAppDownloadBanner />

      {/* ── 2. FILTER TABS ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[var(--border-default)] pb-1">
        <div className="flex items-center gap-1 sm:gap-2 overflow-x-auto scrollbar-none">
          <button
            type="button"
            onClick={() => setActiveTab("all")}
            className={`pb-3 px-3 text-xs font-bold transition-all border-b-2 cursor-pointer shrink-0 ${
              activeTab === "all"
                ? "border-[var(--brand-primary)] text-[var(--brand-text)]"
                : "border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            {t("tabAll")} ({appointments.length})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("upcoming")}
            className={`pb-3 px-3 text-xs font-bold transition-all border-b-2 cursor-pointer shrink-0 ${
              activeTab === "upcoming"
                ? "border-[var(--brand-primary)] text-[var(--brand-text)]"
                : "border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            {t("tabUpcoming")} ({upcomingAppointments.length})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("completed")}
            className={`pb-3 px-3 text-xs font-bold transition-all border-b-2 cursor-pointer shrink-0 ${
              activeTab === "completed"
                ? "border-[var(--brand-primary)] text-[var(--brand-text)]"
                : "border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            {t("tabCompleted")} ({completedAppointments.length})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("cancelled")}
            className={`pb-3 px-3 text-xs font-bold transition-all border-b-2 cursor-pointer shrink-0 ${
              activeTab === "cancelled"
                ? "border-[var(--brand-primary)] text-[var(--brand-text)]"
                : "border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            {t("tabCancelled")} ({cancelledAppointments.length})
          </button>
        </div>

        {studios.length > 1 && (
          <div className="flex items-center gap-2 mb-2 sm:mb-0">
            <span className="text-xs text-[var(--text-muted)]">Studio:</span>
            <select
              value={selectedStudioId}
              onChange={(e) => {
                setSelectedDetailAppointment(null);
                setSelectedCancelAppointment(null);
                setIsDetailModalOpen(false);
                setIsCancelModalOpen(false);
                setSelectedStudioId(e.target.value);
              }}
              className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-lg px-2.5 py-1 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--brand-primary)]"
            >
              <option value="all">Tất cả studios</option>
              {studios.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* ── 3. APPOINTMENTS LIST CONTAINER ── */}
      <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] overflow-hidden shadow-[var(--shadow-card)]">
        {bookingsError ? (
          <div role="alert" className="p-6 text-sm">
            {bookingsError.message}
            <button
              type="button"
              onClick={() => void reloadBookings()}
              className="ml-3 underline"
            >
              Thử lại
            </button>
          </div>
        ) : isLoading ? (
          <div className="p-12 text-center text-xs text-[var(--text-muted)] flex flex-col items-center justify-center gap-2">
            <SpinnerGap
              size={22}
              className="animate-spin text-[var(--brand-primary)]"
            />
            <span>{t("loading")}</span>
          </div>
        ) : displayedAppointments.length === 0 ? (
          <div className="p-10 text-center space-y-3.5">
            <div className="w-12 h-12 rounded-2xl bg-[var(--brand-surface)] text-[var(--brand-primary)] flex items-center justify-center mx-auto">
              <UserFocus size={24} />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-bold text-[var(--text-primary)] font-manrope">
                {activeTab === "upcoming"
                  ? t("noUpcoming")
                  : activeTab === "completed"
                    ? t("noPast")
                    : activeTab === "cancelled"
                      ? "Chưa có lịch hẹn nào bị hủy."
                      : t("noAppointments")}
              </p>
              <p className="text-xs text-[var(--text-muted)] max-w-sm mx-auto">
                {t("requestSessionDesc")}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsRequestModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--brand-surface)] text-[var(--brand-text)] text-xs font-bold hover:bg-[var(--brand-primary)] hover:text-white transition-all cursor-pointer border-none"
            >
              <Plus size={14} weight="bold" />
              <span>{t("bookNow")}</span>
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {displayedAppointments.map((a) => {
              const isUpcoming = a.canCancel;
              const priceFormatted = formatMoney(a.priceAmount, a.currency);

              return (
                <div
                  key={a.id}
                  className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-[var(--bg-surface-hover)] transition-colors"
                >
                  <div className="space-y-2 flex-1">
                    {/* Tags row */}
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold tracking-wide uppercase bg-[var(--brand-surface)] text-[var(--brand-text)] border border-[var(--border-subtle)]">
                        HẸN DỊCH VỤ
                      </span>

                      {renderStatusBadge(a.displayStatus)}

                      {a.studioName && (
                        <span className="text-[11px] text-[var(--text-muted)] flex items-center gap-1 ml-1">
                          <Buildings size={12} /> {a.studioName} · {a.timezone}
                        </span>
                      )}

                      <span className="text-[11px] text-[var(--text-muted)] flex items-center gap-1 ml-1">
                        <Clock size={12} />
                        {new Date(a.startAt).toLocaleString(
                          locale === "vi" ? "vi-VN" : "en-US",
                          {
                            timeZone: a.timezone,
                            weekday: "short",
                            month: "numeric",
                            day: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          },
                        )}
                      </span>
                    </div>

                    {/* Title */}
                    <h3 className="text-sm font-bold text-[var(--text-primary)] font-manrope">
                      {a.title}
                    </h3>

                    {/* Meta info row */}
                    <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--text-muted)]">
                      {a.teacherName && (
                        <span className="flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
                          <UserFocus
                            size={14}
                            className="text-[var(--brand-primary)]"
                          />
                          <span>HLV: {a.teacherName}</span>
                        </span>
                      )}

                      {a.locationName && (
                        <span className="flex items-center gap-1.5">
                          <MapPin size={14} />
                          <span>
                            {a.locationName}
                            {a.roomName ? ` (${a.roomName})` : ""}
                          </span>
                        </span>
                      )}

                      {priceFormatted && (
                        <span className="flex items-center gap-1 text-[var(--brand-text)] font-semibold">
                          <CurrencyCircleDollar size={14} />
                          <span>{priceFormatted}</span>
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Actions Column */}
                  <div className="flex max-w-full flex-wrap items-center gap-2 self-start sm:self-center shrink-0">
                    <button type="button" onClick={()=>setPaymentId(a.id)} className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[var(--border-default)] px-3 py-1.5 text-xs font-semibold">
                      <CurrencyCircleDollar size={14}/><span>Thanh toán / xem đơn</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedDetailAppointment(a);
                        setIsDetailModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--border-default)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-all cursor-pointer bg-[var(--bg-surface)] shadow-2xs"
                    >
                      <Eye size={14} />
                      <span>{t("viewDetails")}</span>
                    </button>

                    {isUpcoming && (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedCancelAppointment(a);
                          setIsCancelModalOpen(true);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[var(--state-danger-border)] text-[var(--state-danger-text)] hover:bg-[var(--state-danger-bg)] text-xs font-semibold transition-all cursor-pointer bg-transparent"
                      >
                        <Trash size={14} />
                        <span>{t("cancelAppointment")}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ── 4. MODALS ── */}
      {hasNextPage && (
        <button
          type="button"
          disabled={isFetchingNextPage}
          onClick={() => void fetchNextPage()}
          className="w-full rounded-xl border p-3"
        >
          {isFetchingNextPage ? "Đang tải…" : "Xem thêm lịch hẹn"}
        </button>
      )}
      {appointments.length > 0 && (
        <p className="text-xs text-[var(--text-muted)]">
          Đã tải {appointments.length} lịch hẹn. Giờ hiển thị theo múi giờ
          studio.
        </p>
      )}
      <RequestAppointmentModal
        isOpen={isRequestModalOpen}
        onClose={() => setIsRequestModalOpen(false)}
        onSuccessToast={(msg) => showToast(msg, "success")}
        onErrorToast={(msg) => showToast(msg, "error")}
      />

      {paymentAppointment&&<CustomerAppointmentPurchase key={JSON.stringify([actorScope,paymentAppointment.organizationId,paymentAppointment.id])} scope={{organizationId:paymentAppointment.organizationId,viewerUserId:actorId,sessionId:actorSessionId,appointmentId:paymentAppointment.id}} title={paymentAppointment.title} onClose={()=>setPaymentId(null)}/>}
      <AppointmentDetailModal
        appointment={detailAppointment}
        isOpen={isDetailModalOpen}
        onClose={() => {
          setIsDetailModalOpen(false);
          setSelectedDetailAppointment(null);
        }}
        onRequestCancel={(apt) => {
          setSelectedCancelAppointment(apt);
          setIsCancelModalOpen(true);
        }}
      />

      <CancelAppointmentModal
        appointment={cancelAppointment}
        isOpen={isCancelModalOpen}
        onClose={() => {
          setIsCancelModalOpen(false);
          setSelectedCancelAppointment(null);
        }}
        onSuccessToast={(msg) => showToast(msg, "success")}
        onErrorToast={(msg) => showToast(msg, "error")}
      />
    </div>
  );
}
