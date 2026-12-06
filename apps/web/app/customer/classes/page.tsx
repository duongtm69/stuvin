"use client";

/**
 * apps/web/app/customer/classes/page.tsx
 *
 * Customer Classes & Schedule — STUVIN Parity (Tab 2).
 * Features:
 * - Tab 1: "My Classes" (Upcoming & Past booked classes with cancellation support & policy notice)
 * - Tab 2: "Schedule & Book" (All upcoming class schedules with search, discipline filtering, and confirmation booking modal)
 * Catalog data comes from the authenticated tenant API; operational gates are recorded separately.
 */

import {
  customerBookingStatusLabel,
  type CustomerBooking,
  type CustomerBookingsPage,
} from "@stuvin/api-client";
import React, { useState, useMemo, useEffect, useRef } from "react";
import {
  useQuery,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { CalendarCheck } from "@phosphor-icons/react/dist/csr/CalendarCheck";
import { Clock } from "@phosphor-icons/react/dist/csr/Clock";
import { MapPin } from "@phosphor-icons/react/dist/csr/MapPin";
import { User } from "@phosphor-icons/react/dist/csr/User";
import { CheckCircle } from "@phosphor-icons/react/dist/csr/CheckCircle";
import { SpinnerGap } from "@phosphor-icons/react/dist/csr/SpinnerGap";
import { X } from "@phosphor-icons/react/dist/csr/X";
import { Plus } from "@phosphor-icons/react/dist/csr/Plus";
import { CaretDown } from "@phosphor-icons/react/dist/csr/CaretDown";
import { CaretUp } from "@phosphor-icons/react/dist/csr/CaretUp";
import { MagnifyingGlass } from "@phosphor-icons/react/dist/csr/MagnifyingGlass";
import { Warning } from "@phosphor-icons/react/dist/csr/Warning";
import { Check } from "@phosphor-icons/react/dist/csr/Check";
import { Tag } from "@phosphor-icons/react/dist/csr/Tag";
import { Buildings } from "@phosphor-icons/react/dist/csr/Buildings";
import { useTranslations, useLocale } from "next-intl";
import { CustomerBookNowStudios } from "@/components/customer/customer-book-now-studios";
import { CustomerAppDownloadBanner } from "@/components/customer/customer-app-download-banner";
import { authClient } from "@/lib/auth-client";

interface CustomerClassItem {
  id: string;
  classSessionId?: string | null;
  name: string;
  description?: string | null;
  startAt: string;
  endAt: string;
  room?: { id: string; name: string; capacity?: number | null } | null;
  teacher?: {
    id: string;
    fullName: string;
    avatarUrl?: string | null;
    specialties?: string[];
  } | null;
  maxCapacity?: number | null;
  classType?: string;
  isPrivate?: boolean;
  enableWaitlist: boolean;
  price?: number | null;
  currency: string;
  timezone: string;
  locationProvidedAfterBooking: boolean;
  bookedCount?: number;
  availableSpots?: number | null;
  isWaitlist?: boolean;
  bookedByMe?: boolean;
  discipline?: "reformer" | "yoga" | "mat_pilates" | "general";
  studio?: {
    id: string;
    name: string;
    slug: string;
    logo?: string | null;
  } | null;
}

type CustomerBookingItem = CustomerBooking;

export default function CustomerClassesPage() {
  const t = useTranslations("customerClasses");
  const locale = useLocale();
  const queryClient = useQueryClient();
  const { data: sessionData, isPending: sessionPending } =
    authClient.useSession();
  const actorId = sessionData?.user.id;

  const [selectedStudioId, setSelectedStudioId] = useState<string>("all");
  const [privateClassId, setPrivateClassId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"my_classes" | "browse">(
    "my_classes",
  );
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedDiscipline, setSelectedDiscipline] = useState<
    "all" | "reformer" | "yoga" | "mat_pilates" | "general"
  >("all");

  // Modals state
  const [cancelingBooking, setCancelingBooking] =
    useState<CustomerBookingItem | null>(null);
  const [bookingTarget, setBookingTarget] = useState<CustomerClassItem | null>(
    null,
  );

  const [toast, setToast] = useState<{
    message: string;
    type: "success" | "error";
  } | null>(null);
  const [upcomingCollapsed, setUpcomingCollapsed] = useState(false);
  const [pastCollapsed, setPastCollapsed] = useState(false);

  useEffect(() => {
    const classScheduleId = new URLSearchParams(window.location.search).get(
      "classScheduleId",
    );
    if (classScheduleId) {
      setPrivateClassId(classScheduleId);
      setActiveTab("browse");
    }
  }, []);

  // 0. Fetch customer's enrolled studios
  const {
    data: studiosData,
    error: studiosError,
    refetch: reloadStudios,
  } = useQuery<{
    studios: Array<{ id: string; name: string; slug: string }>;
  }>({
    queryKey: ["customer-studios", actorId],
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

  // 1. Fetch available classes to book
  const {
    data: classData,
    isLoading: loadingClasses,
    isError: classesError,
    refetch: reloadClasses,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
  } = useInfiniteQuery({
    queryKey: [
      "customer-classes",
      "catalog-v2",
      selectedStudioId,
      privateClassId,
      actorId,
    ],
    enabled: Boolean(actorId),
    initialPageParam: null as string | null,
    queryFn: async ({
      pageParam,
      signal,
    }): Promise<{
      classes: CustomerClassItem[];
      nextCursor: string | null;
    }> => {
      const params = new URLSearchParams();
      if (selectedStudioId !== "all")
        params.set("organizationId", selectedStudioId);
      if (privateClassId) params.set("classScheduleId", privateClassId);
      if (pageParam) params.set("cursor", pageParam);
      const url = `/api/customer/classes${params.size ? `?${params.toString()}` : ""}`;
      const res = await fetch(url, { signal });
      if (!res.ok) throw new Error("Could not load the class catalog");
      return res.json();
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    staleTime: 0,
    refetchOnMount: "always",
  });

  // Personal bookings use authorized cursor pages, independently of the public catalog.
  const {
    data: bookingsData,
    isLoading: loadingBookings,
    error: bookingsError,
    refetch: reloadBookings,
    hasNextPage: hasMoreBookings,
    fetchNextPage: nextBookings,
    isFetchingNextPage: loadingMoreBookings,
  } = useInfiniteQuery({
    queryKey: [
      "customer-bookings",
      selectedStudioId,
      "CLASS",
      "cursor-v1",
      actorId,
    ],
    enabled: Boolean(actorId),
    initialPageParam: null as string | null,
    queryFn: async ({ pageParam, signal }): Promise<CustomerBookingsPage> => {
      const params = new URLSearchParams({ type: "CLASS" });
      if (selectedStudioId !== "all")
        params.set("organizationId", selectedStudioId);
      if (pageParam) params.set("cursor", pageParam);
      const res = await fetch(`/api/customer/bookings?${params}`, { signal });
      if (!res.ok)
        throw new Error("Không thể tải lịch lớp của bạn. Vui lòng thử lại.");
      return res.json();
    },
    getNextPageParam: (page) => page.nextCursor ?? undefined,
    retry: false,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });
  const myClasses = bookingsData?.pages.flatMap((page) => page.bookings) ?? [];
  const upcomingClasses = myClasses.filter((booking) => booking.isUpcoming);
  const pastClasses = myClasses.filter((booking) => !booking.isUpcoming);

  const availableClasses = useMemo(
    () => classData?.pages.flatMap((page) => page.classes) ?? [],
    [classData?.pages],
  );

  // Filtered available classes
  const filteredClasses = useMemo(() => {
    return availableClasses.filter((cls) => {
      // Discipline filter
      if (
        selectedDiscipline !== "all" &&
        cls.discipline !== selectedDiscipline
      ) {
        return false;
      }

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase().trim();
        const nameMatch = cls.name.toLowerCase().includes(q);
        const teacherMatch = cls.teacher?.fullName.toLowerCase().includes(q);
        const roomMatch = cls.room?.name.toLowerCase().includes(q);
        const studioMatch = cls.studio?.name.toLowerCase().includes(q);
        if (!nameMatch && !teacherMatch && !roomMatch && !studioMatch) {
          return false;
        }
      }

      return true;
    });
  }, [availableClasses, selectedDiscipline, searchQuery]);

  const cancelScope = `${actorId ?? ""}:${selectedStudioId}`;
  const activeCancelScope = useRef(cancelScope);
  activeCancelScope.current = cancelScope;
  const cancelBusy = useRef(false),
    cancelController = useRef<AbortController | null>(null);
  const cancelAttempts = useRef(new Map<string, string>());
  useEffect(() => {
    cancelBusy.current = false;
    return () => cancelController.current?.abort();
  }, [cancelScope]);
  const cancelMutation = useMutation({
    mutationFn: async (attempt: {
      enrollmentId: string;
      organizationId: string;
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
        body: JSON.stringify({
          enrollmentId: attempt.enrollmentId,
          organizationId: attempt.organizationId,
        }),
        signal: attempt.request.signal,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Cancellation failed");
      if (
        data.success !== true ||
        ![
          "CANCELLED",
          "CANCELLED_EARLY",
          "CANCELLED_LATE",
          "CANCELLED_BY_STUDIO",
        ].includes(data.status)
      )
        throw new Error(
          "Chưa xác minh được kết quả hủy lớp. Vui lòng thử lại.",
        );
      return data as { success: true; message?: string };
    },
    onSuccess: (data, attempt) => {
      if (
        attempt.request.signal.aborted ||
        attempt.scope !== activeCancelScope.current
      )
        return;
      cancelAttempts.current.delete(`${attempt.scope}:${attempt.enrollmentId}`);
      setToast({
        message: data.message || t("toastCancelSuccess"),
        type: "success",
      });
      void queryClient.invalidateQueries({ queryKey: ["customer-bookings"] });
      void queryClient.invalidateQueries({ queryKey: ["customer-classes"] });
      setCancelingBooking(null);
      setTimeout(() => setToast(null), 4000);
    },
    onError: (error: Error, attempt) => {
      if (
        !attempt.request.signal.aborted &&
        attempt.scope === activeCancelScope.current
      ) {
        setToast({ message: error.message, type: "error" });
        setTimeout(() => setToast(null), 4000);
      }
    },
    onSettled: (_data, _error, attempt) => {
      if (cancelController.current === attempt.request) {
        cancelBusy.current = false;
        cancelController.current = null;
      }
    },
  });
  function submitCancellation(booking: CustomerBooking) {
    if (!booking.canCancel || !actorId || cancelBusy.current) return;
    const intent = `${cancelScope}:${booking.id}`,
      key =
        cancelAttempts.current.get(intent) ??
        `cancel_class_${crypto.randomUUID()}`;
    cancelAttempts.current.set(intent, key);
    const request = new AbortController();
    cancelController.current = request;
    cancelBusy.current = true;
    cancelMutation.mutate({
      enrollmentId: booking.id,
      organizationId: booking.organizationId,
      key,
      scope: cancelScope,
      request,
    });
  }

  // Book class mutation
  const bookMutation = useMutation({
    mutationFn: async (target: CustomerClassItem) => {
      const res = await fetch("/api/customer/book", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          classScheduleId: target.id,
          classSessionId: target.classSessionId,
          paymentMode: target.price === 0 ? "DROP_IN" : "CREDIT",
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || "Booking failed");
      }
      return res.json();
    },
    onSuccess: (resData) => {
      setToast({
        message: resData.message || t("toastBookSuccess"),
        type: "success",
      });
      queryClient.invalidateQueries({ queryKey: ["customer-bookings"] });
      queryClient.invalidateQueries({ queryKey: ["customer-classes"] });
      setBookingTarget(null);
      setActiveTab("my_classes");
      setTimeout(() => setToast(null), 4000);
    },
    onError: (err: Error) => {
      setToast({ message: err.message || t("toastBookError"), type: "error" });
      setTimeout(() => setToast(null), 4000);
    },
  });

  // Date formatters
  const formatDateLong = (dateStr: string, timeZone: string) => {
    return new Date(dateStr).toLocaleDateString(
      locale === "vi" ? "vi-VN" : "en-US",
      {
        weekday: "short",
        month: "short",
        day: "numeric",
        timeZone,
      },
    );
  };

  const formatTimeRange = (
    startStr: string,
    endStr: string,
    timeZone: string,
  ) => {
    const start = new Date(startStr).toLocaleTimeString(
      locale === "vi" ? "vi-VN" : "en-US",
      {
        hour: "2-digit",
        minute: "2-digit",
        timeZone,
      },
    );
    const end = new Date(endStr).toLocaleTimeString(
      locale === "vi" ? "vi-VN" : "en-US",
      {
        hour: "2-digit",
        minute: "2-digit",
        timeZone,
      },
    );
    return `${start} - ${end}`;
  };
  const formatPrice = (item: CustomerClassItem) =>
    item.price === null || item.price === undefined
      ? locale === "vi"
        ? "Chưa cấu hình giá đặt lẻ"
        : "Drop-in price not configured"
      : item.price === 0
        ? locale === "vi"
          ? "Miễn phí"
          : "Free"
        : `${item.price.toLocaleString(locale === "vi" ? "vi-VN" : "en-US")} ${item.currency}`;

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
      {activeTab === "my_classes" && bookingsError && (
        <div role="alert" className="rounded-xl border p-3 text-sm">
          {bookingsError.message}
          <button
            type="button"
            onClick={() => void reloadBookings()}
            className="ml-3 underline"
          >
            Thử lại
          </button>
        </div>
      )}
      {activeTab === "my_classes" && hasMoreBookings && (
        <button
          type="button"
          onClick={() => void nextBookings()}
          disabled={loadingMoreBookings}
          className="rounded-xl border p-3 text-sm"
        >
          {loadingMoreBookings ? "Đang tải…" : "Xem thêm lịch đã đặt"}
        </button>
      )}
      {/* Toast Notification */}
      {toast && (
        <div
          role={toast.type === "error" ? "alert" : "status"}
          className={`p-3.5 rounded-xl text-xs font-semibold flex items-center justify-between shadow-sm transition-all ${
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
            aria-label="Close toast"
          >
            <X size={14} />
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
          onClick={() =>
            setActiveTab(activeTab === "my_classes" ? "browse" : "my_classes")
          }
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[var(--brand-primary)] text-white text-xs font-bold hover:bg-[var(--brand-primary-hover)] transition-all cursor-pointer border-none shadow-xs self-start sm:self-auto"
        >
          {activeTab === "my_classes" ? (
            <>
              <Plus size={15} weight="bold" />
              <span>{t("bookNewClass")}</span>
            </>
          ) : (
            <>
              <CalendarCheck size={15} weight="bold" />
              <span>{t("viewMySchedule")}</span>
            </>
          )}
        </button>
      </div>

      {/* ── STUVIN PARITY: BOOK NOW STUDIOS & APP DOWNLOAD BANNER ── */}
      <CustomerBookNowStudios />
      <CustomerAppDownloadBanner />

      {/* ── 2. TABS ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[var(--border-default)] pb-1">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("my_classes")}
            className={`pb-3 px-3 text-xs font-bold transition-all border-b-2 cursor-pointer ${
              activeTab === "my_classes"
                ? "border-[var(--brand-primary)] text-[var(--brand-text)]"
                : "border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            {t("tabSchedule")} ({upcomingClasses.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("browse")}
            className={`pb-3 px-3 text-xs font-bold transition-all border-b-2 cursor-pointer ${
              activeTab === "browse"
                ? "border-[var(--brand-primary)] text-[var(--brand-text)]"
                : "border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]"
            }`}
          >
            {t("tabBrowse")}
          </button>
        </div>

        {studios.length > 1 && (
          <div className="flex items-center gap-2 mb-2 sm:mb-0">
            <span className="text-xs text-[var(--text-muted)]">Studio:</span>
            <select
              value={selectedStudioId}
              onChange={(e) => {
                setCancelingBooking(null);
                setBookingTarget(null);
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

      {/* ── 3. TAB 1: MY SCHEDULE ── */}
      {activeTab === "my_classes" && !bookingsError && (
        <div className="space-y-6">
          {/* Upcoming Card with Collapsible Header */}
          <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] overflow-hidden shadow-[var(--shadow-card)]">
            <button
              type="button"
              onClick={() => setUpcomingCollapsed(!upcomingCollapsed)}
              className="w-full px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between cursor-pointer bg-transparent border-none text-left"
            >
              <h2 className="text-sm font-bold text-[var(--text-primary)] font-manrope">
                {t("upcoming")} ({upcomingClasses.length})
              </h2>
              <div className="text-[var(--text-muted)]">
                {upcomingCollapsed ? (
                  <CaretDown size={16} weight="bold" />
                ) : (
                  <CaretUp size={16} weight="bold" />
                )}
              </div>
            </button>

            {!upcomingCollapsed &&
              (loadingBookings || sessionPending ? (
                <div className="p-8 text-center text-xs text-[var(--text-muted)] flex items-center justify-center gap-2">
                  <SpinnerGap
                    size={16}
                    className="animate-spin text-[var(--brand-primary)]"
                  />
                  <span>{t("loadingSchedule")}</span>
                </div>
              ) : upcomingClasses.length === 0 ? (
                <div className="p-8 text-center space-y-3">
                  <p className="text-xs text-[var(--text-muted)]">
                    {t("noUpcoming")}
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab("browse")}
                    className="px-4 py-2 rounded-xl bg-[var(--brand-surface)] text-[var(--brand-text)] text-xs font-bold hover:bg-[var(--brand-primary)] hover:text-white transition-all cursor-pointer border-none"
                  >
                    {t("browseAndBook")}
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {upcomingClasses.map((cls) => (
                    <div
                      key={cls.id}
                      className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    >
                      <div className="space-y-2">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[var(--state-success-bg)] text-[var(--state-success-text)] border border-[var(--state-success-border)]">
                            {customerBookingStatusLabel(
                              cls.displayStatus,
                              locale,
                            )}
                          </span>
                          <span className="text-[11px] text-[var(--text-muted)] flex items-center gap-1">
                            <Clock size={12} />
                            {new Date(cls.startAt).toLocaleString(
                              locale === "vi" ? "vi-VN" : "en-US",
                              {
                                timeZone: cls.timezone,
                                weekday: "short",
                                month: "short",
                                day: "numeric",
                                hour: "2-digit",
                                minute: "2-digit",
                              },
                            )}
                          </span>
                          {cls.studioName && (
                            <span className="text-[11px] text-[var(--text-muted)] flex items-center gap-1 font-medium">
                              <Buildings size={12} />
                              {cls.studioName} · {cls.timezone}
                            </span>
                          )}
                        </div>

                        <h3 className="text-sm font-bold text-[var(--text-primary)] font-manrope">
                          {cls.title}
                        </h3>

                        <div className="flex items-center gap-3 text-xs text-[var(--text-secondary)] flex-wrap">
                          {cls.teacherName && (
                            <span className="flex items-center gap-1">
                              <User
                                size={13}
                                className="text-[var(--text-muted)]"
                              />
                              <span>{cls.teacherName}</span>
                            </span>
                          )}
                          {cls.locationProvidedAfterBooking ? (
                            <span>
                              {locale === "vi"
                                ? "Địa điểm sẽ được studio cung cấp"
                                : "Location provided by the studio"}
                            </span>
                          ) : (
                            cls.roomName && (
                              <span className="flex items-center gap-1">
                                <MapPin
                                  size={13}
                                  className="text-[var(--text-muted)]"
                                />
                                <span>{cls.roomName}</span>
                              </span>
                            )
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={!cls.canCancel}
                        onClick={() => setCancelingBooking(cls)}
                        className="px-3 py-1.5 rounded-lg border border-[var(--state-danger-border)] text-[var(--state-danger-text)] hover:bg-[var(--state-danger-bg)] text-xs font-semibold transition-all cursor-pointer self-start sm:self-center bg-transparent"
                      >
                        {t("cancelBooking")}
                      </button>
                    </div>
                  ))}
                </div>
              ))}
          </div>

          {/* Past Card with Collapsible Header */}
          <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] overflow-hidden shadow-[var(--shadow-card)]">
            <button
              type="button"
              onClick={() => setPastCollapsed(!pastCollapsed)}
              className="w-full px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between cursor-pointer bg-transparent border-none text-left"
            >
              <h2 className="text-sm font-bold text-[var(--text-primary)] font-manrope">
                {t("past")} ({pastClasses.length})
              </h2>
              <div className="text-[var(--text-muted)]">
                {pastCollapsed ? (
                  <CaretDown size={16} weight="bold" />
                ) : (
                  <CaretUp size={16} weight="bold" />
                )}
              </div>
            </button>

            {!pastCollapsed &&
              (loadingBookings || sessionPending ? null : pastClasses.length ===
                0 ? (
                <div className="p-8 text-center text-xs text-[var(--text-muted)]">
                  {t("noPast")}
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-subtle)]">
                  {pastClasses.map((cls) => (
                    <div
                      key={cls.id}
                      className="px-5 py-3.5 flex items-center justify-between gap-4 text-xs"
                    >
                      <div>
                        <h4 className="font-semibold text-[var(--text-primary)] font-manrope">
                          {cls.title}
                        </h4>
                        <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                          {new Date(cls.startAt).toLocaleString(
                            locale === "vi" ? "vi-VN" : "en-US",
                            {
                              timeZone: cls.timezone,
                              month: "short",
                              day: "numeric",
                              year: "numeric",
                              hour: "2-digit",
                              minute: "2-digit",
                            },
                          )}
                        </p>
                      </div>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                          cls.status.startsWith("CANCEL")
                            ? "bg-[var(--state-danger-bg)] text-[var(--state-danger-text)]"
                            : "bg-[var(--bg-surface-muted)] text-[var(--text-muted)]"
                        }`}
                      >
                        {customerBookingStatusLabel(cls.displayStatus, locale)}
                      </span>
                    </div>
                  ))}
                </div>
              ))}
          </div>
        </div>
      )}

      {/* ── 4. TAB 2: BROWSE & BOOK ── */}
      {activeTab === "browse" && (
        <div className="space-y-4">
          {/* Search & Discipline Filter Bar */}
          <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] p-4 shadow-[var(--shadow-card)] space-y-3">
            {/* Search Input */}
            <div className="relative">
              <MagnifyingGlass
                size={16}
                className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t("searchPlaceholder")}
                className="w-full pl-9 pr-8 py-2.5 rounded-xl border border-[var(--border-default)] bg-[var(--bg-card)] text-xs text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--brand-primary)] transition-all"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer bg-transparent border-none"
                >
                  <X size={14} />
                </button>
              )}
            </div>

            {/* Discipline Pills */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-thin">
              <button
                type="button"
                onClick={() => setSelectedDiscipline("all")}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer border ${
                  selectedDiscipline === "all"
                    ? "bg-[var(--brand-primary)] text-white border-transparent"
                    : "bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:border-[var(--border-default)]"
                }`}
              >
                {t("allDisciplines")}
              </button>
              <button
                type="button"
                onClick={() => setSelectedDiscipline("reformer")}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer border ${
                  selectedDiscipline === "reformer"
                    ? "bg-[var(--brand-primary)] text-white border-transparent"
                    : "bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:border-[var(--border-default)]"
                }`}
              >
                {t("reformer")}
              </button>
              <button
                type="button"
                onClick={() => setSelectedDiscipline("yoga")}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer border ${
                  selectedDiscipline === "yoga"
                    ? "bg-[var(--brand-primary)] text-white border-transparent"
                    : "bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:border-[var(--border-default)]"
                }`}
              >
                {t("yoga")}
              </button>
              <button
                type="button"
                onClick={() => setSelectedDiscipline("mat_pilates")}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-all cursor-pointer border ${
                  selectedDiscipline === "mat_pilates"
                    ? "bg-[var(--brand-primary)] text-white border-transparent"
                    : "bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:border-[var(--border-default)]"
                }`}
              >
                {t("matPilates")}
              </button>
            </div>
          </div>

          {/* Classes Grid */}
          {loadingClasses || sessionPending ? (
            <div className="p-12 text-center text-xs text-[var(--text-muted)] flex items-center justify-center gap-2">
              <SpinnerGap
                size={18}
                className="animate-spin text-[var(--brand-primary)]"
              />
              <span>{t("loadingSchedule")}</span>
            </div>
          ) : classesError ? (
            <div
              role="alert"
              className="p-8 text-center space-y-3 text-sm text-[var(--text-secondary)]"
            >
              <p>
                {locale === "vi"
                  ? "Không thể tải danh sách lớp. Vui lòng kiểm tra quyền truy cập studio hoặc thử lại."
                  : "Could not load classes. Check your studio access or try again."}
              </p>
              <button
                type="button"
                onClick={() => reloadClasses()}
                className="px-4 py-2 rounded-xl bg-[var(--brand-primary)] text-white"
              >
                {locale === "vi" ? "Thử lại" : "Retry"}
              </button>
            </div>
          ) : availableClasses.length === 0 ? (
            <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] p-12 text-center shadow-[var(--shadow-card)] space-y-2">
              <CalendarCheck
                size={36}
                className="mx-auto text-[var(--text-muted)] opacity-60"
              />
              <h3 className="text-sm font-bold text-[var(--text-primary)] font-manrope">
                {t("noClassesScheduled")}
              </h3>
              <p className="text-xs text-[var(--text-muted)]">
                {t("noClassesDesc")}
              </p>
            </div>
          ) : filteredClasses.length === 0 ? (
            <div className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] p-8 text-center shadow-[var(--shadow-card)] space-y-3">
              <p className="text-xs font-medium text-[var(--text-muted)]">
                {t("noClassesFiltered")}
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">
                {t("noClassesFilteredDesc")}
              </p>
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  setSelectedDiscipline("all");
                }}
                className="px-3 py-1.5 rounded-lg bg-[var(--brand-surface)] text-[var(--brand-text)] text-xs font-semibold hover:bg-[var(--brand-primary)] hover:text-white transition-all cursor-pointer border-none"
              >
                {t("clearFilter")}
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredClasses.map((cls) => {
                const isFewSpots =
                  cls.availableSpots !== null &&
                  cls.availableSpots !== undefined &&
                  cls.availableSpots <= 2 &&
                  cls.availableSpots > 0;
                const isFull = cls.isWaitlist || cls.availableSpots === 0;
                const isPrivateClass =
                  cls.isPrivate || cls.classType === "PRIVATE_CLASS";
                const privateCapacityMissing =
                  isPrivateClass && (!cls.maxCapacity || cls.maxCapacity < 1);

                return (
                  <div
                    key={`${cls.id}:${cls.classSessionId || "schedule"}`}
                    className="bg-[var(--bg-surface)] rounded-2xl border border-[var(--border-default)] p-5 flex flex-col justify-between space-y-4 hover:border-[var(--border-strong)] transition-all shadow-[var(--shadow-card)]"
                  >
                    <div className="space-y-3">
                      {/* Top Badges: Spots & Price */}
                      <div className="flex items-center justify-between gap-2">
                        {privateCapacityMissing ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[var(--state-warning-bg)] text-[var(--state-warning-text)] border border-[var(--state-warning-border)]">
                            {t("privateCapacityMissing")}
                          </span>
                        ) : isFewSpots ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[var(--state-warning-bg)] text-[var(--state-warning-text)] border border-[var(--state-warning-border)]">
                            {t("spotsOnlyLeft", {
                              count: cls.availableSpots ?? 0,
                            })}
                          </span>
                        ) : isFull ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[var(--state-danger-bg)] text-[var(--state-danger-text)] border border-[var(--state-danger-border)]">
                            {t("fullWaitlist")}
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[var(--brand-surface)] text-[var(--brand-text)] border border-[var(--border-subtle)]">
                            {cls.availableSpots !== null &&
                            cls.availableSpots !== undefined
                              ? `${cls.availableSpots} ${t("spotsAvailable")}`
                              : cls.maxCapacity
                                ? t("spotsCount", { count: cls.maxCapacity })
                                : t("groupSession")}
                          </span>
                        )}

                        <span className="text-xs font-bold text-[var(--brand-primary)] font-manrope">
                          {formatPrice(cls)}
                        </span>
                      </div>

                      {/* Class Title & Discipline Pill */}
                      <div>
                        <div className="flex items-center gap-1.5 mb-1">
                          {isPrivateClass && (
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[var(--brand-surface)] text-[var(--brand-text)] border border-[var(--border-subtle)]">
                              {t("privateClass")}
                            </span>
                          )}
                          {cls.discipline && cls.discipline !== "general" && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[var(--bg-surface-muted)] text-[var(--text-muted)] border border-[var(--border-subtle)]">
                              <Tag size={10} />
                              {cls.discipline === "reformer"
                                ? t("reformer")
                                : cls.discipline === "yoga"
                                  ? t("yoga")
                                  : t("matPilates")}
                            </span>
                          )}
                          {cls.studio?.name && (
                            <span className="text-[10px] text-[var(--text-muted)] font-medium">
                              &bull; {cls.studio.name}
                            </span>
                          )}
                        </div>

                        <h3 className="font-bold text-[var(--text-primary)] text-sm sm:text-base font-manrope leading-snug">
                          {cls.name}
                        </h3>
                      </div>

                      {cls.description && (
                        <p className="text-xs text-[var(--text-secondary)] line-clamp-2">
                          {cls.description}
                        </p>
                      )}

                      {/* Details: Time, Instructor, Room */}
                      <div className="pt-1 space-y-1.5 text-xs text-[var(--text-secondary)]">
                        <div className="flex items-center gap-2">
                          <Clock
                            size={14}
                            className="text-[var(--brand-primary)] shrink-0"
                          />
                          <span>
                            {formatDateLong(cls.startAt, cls.timezone)} &bull;{" "}
                            {formatTimeRange(
                              cls.startAt,
                              cls.endAt,
                              cls.timezone,
                            )}{" "}
                            ({cls.timezone})
                          </span>
                        </div>
                        {cls.teacher && (
                          <div className="flex items-center gap-2">
                            <User
                              size={14}
                              className="text-[var(--text-muted)] shrink-0"
                            />
                            <span>
                              {t("instructor")}:{" "}
                              <strong className="font-semibold text-[var(--text-primary)]">
                                {cls.teacher.fullName}
                              </strong>
                            </span>
                          </div>
                        )}
                        {cls.room && (
                          <div className="flex items-center gap-2">
                            <MapPin
                              size={14}
                              className="text-[var(--text-muted)] shrink-0"
                            />
                            <span>
                              {t("room")}: {cls.room.name}
                            </span>
                          </div>
                        )}
                        {cls.locationProvidedAfterBooking && (
                          <p>
                            {locale === "vi"
                              ? "Studio sẽ gửi riêng địa điểm."
                              : "The studio will send the location privately."}
                          </p>
                        )}
                      </div>
                    </div>

                    {/* Booking Action */}
                    <div className="pt-3 border-t border-[var(--border-subtle)]">
                      {cls.bookedByMe ? (
                        <button
                          type="button"
                          disabled
                          className="w-full py-2.5 px-4 rounded-xl bg-[var(--bg-surface-muted)] text-[var(--state-success-text)] border border-[var(--state-success-border)] text-xs font-bold flex items-center justify-center gap-1.5 cursor-not-allowed opacity-90"
                        >
                          <Check size={15} weight="bold" />
                          <span>{t("bookedAlready")}</span>
                        </button>
                      ) : privateCapacityMissing ? (
                        <button
                          type="button"
                          disabled
                          className="w-full py-2.5 px-4 rounded-xl bg-[var(--bg-surface-muted)] text-[var(--text-muted)] text-xs font-bold cursor-not-allowed border-none"
                        >
                          {t("privateCapacityMissing")}
                        </button>
                      ) : isFull && !cls.enableWaitlist ? (
                        <button
                          type="button"
                          disabled
                          className="w-full py-2.5 px-4 rounded-xl bg-[var(--bg-surface-muted)] text-[var(--text-muted)] text-xs font-bold cursor-not-allowed"
                        >
                          {locale === "vi" ? "Lớp đã đầy" : "Class is full"}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setBookingTarget(cls)}
                          className="w-full py-2.5 px-4 rounded-xl bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white text-xs font-bold transition-all flex items-center justify-center gap-1.5 shadow-xs cursor-pointer border-none"
                        >
                          <CalendarCheck size={15} weight="bold" />
                          <span>{t("bookNow")}</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {hasNextPage && !classesError && (
            <div className="pt-4 text-center">
              <button
                type="button"
                disabled={isFetchingNextPage}
                aria-busy={isFetchingNextPage}
                onClick={() => fetchNextPage()}
                className="px-4 py-2 rounded-xl border border-[var(--border-default)] text-sm disabled:opacity-50"
              >
                {isFetchingNextPage
                  ? locale === "vi"
                    ? "Đang tải…"
                    : "Loading…"
                  : locale === "vi"
                    ? "Xem thêm lớp"
                    : "Load more classes"}
              </button>
            </div>
          )}
        </div>
      )}

      {/* ── MODAL 1: CANCELLATION CONFIRMATION MODAL ── */}
      {cancelingBooking &&
        !bookingsError &&
        myClasses.some(
          (row) => row.id === cancelingBooking.id && row.canCancel,
        ) && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 animate-in fade-in duration-150">
            <div
              role="dialog"
              aria-modal="true"
              aria-label={t("cancelModalTitle")}
              className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-5 animate-in zoom-in-95 duration-150"
            >
              <div className="flex items-start gap-3.5">
                <div className="w-10 h-10 rounded-full bg-[var(--state-danger-bg)] text-[var(--state-danger-text)] flex items-center justify-center shrink-0">
                  <Warning size={20} weight="bold" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-base font-bold text-[var(--text-primary)] font-manrope">
                    {t("cancelModalTitle")}
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    {t("cancelModalDesc")}
                  </p>
                </div>
              </div>

              {/* Target Class Info Box */}
              <div className="p-3.5 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] space-y-1.5 text-xs">
                <div className="font-bold text-[var(--text-primary)] font-manrope">
                  {cancelingBooking.title}
                </div>
                <div className="text-[11px] text-[var(--text-muted)] flex items-center gap-1.5">
                  <Clock size={12} />
                  <span>
                    {new Date(cancelingBooking.startAt).toLocaleString(
                      locale === "vi" ? "vi-VN" : "en-US",
                      {
                        timeZone: cancelingBooking.timezone,
                        weekday: "short",
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      },
                    )}
                  </span>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setCancelingBooking(null)}
                  disabled={cancelMutation.isPending}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] transition-all cursor-pointer border border-[var(--border-subtle)] bg-transparent"
                >
                  {t("cancelModalBack")}
                </button>
                <button
                  type="button"
                  onClick={() => submitCancellation(cancelingBooking)}
                  disabled={cancelMutation.isPending}
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-[var(--state-danger-text)] text-white hover:opacity-90 transition-all cursor-pointer border-none shadow-xs flex items-center gap-1.5"
                >
                  {cancelMutation.isPending ? (
                    <>
                      <SpinnerGap size={14} className="animate-spin" />
                      <span>{t("cancelling")}</span>
                    </>
                  ) : (
                    <span>{t("cancelModalConfirm")}</span>
                  )}
                </button>
              </div>
            </div>
          </div>
        )}

      {/* ── MODAL 2: BOOKING CONFIRMATION MODAL ── */}
      {bookingTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4 animate-in fade-in duration-150">
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t("cancelModalTitle")}
            className="bg-[var(--bg-surface)] border border-[var(--border-default)] rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-5 animate-in zoom-in-95 duration-150"
          >
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-full bg-[var(--brand-surface)] text-[var(--brand-primary)] flex items-center justify-center shrink-0">
                <CalendarCheck size={20} weight="bold" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-bold text-[var(--text-primary)] font-manrope">
                  {t("bookModalTitle")}
                </h3>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  {t("bookModalDesc")}
                </p>
              </div>
            </div>

            {/* Target Class Info Box */}
            <div className="p-4 rounded-xl bg-[var(--bg-card)] border border-[var(--border-subtle)] space-y-2 text-xs">
              <div className="font-bold text-sm text-[var(--text-primary)] font-manrope">
                {bookingTarget.name}
              </div>

              <div className="text-[11px] text-[var(--text-secondary)] flex items-center gap-1.5">
                <Clock
                  size={13}
                  className="text-[var(--brand-primary)] shrink-0"
                />
                <span>
                  {formatDateLong(
                    bookingTarget.startAt,
                    bookingTarget.timezone,
                  )}{" "}
                  &bull;{" "}
                  {formatTimeRange(
                    bookingTarget.startAt,
                    bookingTarget.endAt,
                    bookingTarget.timezone,
                  )}{" "}
                  ({bookingTarget.timezone})
                </span>
              </div>

              {bookingTarget.teacher && (
                <div className="text-[11px] text-[var(--text-secondary)] flex items-center gap-1.5">
                  <User
                    size={13}
                    className="text-[var(--text-muted)] shrink-0"
                  />
                  <span>
                    {t("instructor")}:{" "}
                    <strong className="font-semibold text-[var(--text-primary)]">
                      {bookingTarget.teacher.fullName}
                    </strong>
                  </span>
                </div>
              )}

              {bookingTarget.room && (
                <div className="text-[11px] text-[var(--text-secondary)] flex items-center gap-1.5">
                  <MapPin
                    size={13}
                    className="text-[var(--text-muted)] shrink-0"
                  />
                  <span>
                    {t("room")}: {bookingTarget.room.name}
                  </span>
                </div>
              )}

              <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between font-medium">
                <span className="text-[11px] text-[var(--text-muted)]">
                  Chi phí:
                </span>
                <span className="font-bold text-[var(--brand-primary)] font-manrope">
                  {formatPrice(bookingTarget)}
                </span>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setBookingTarget(null)}
                disabled={bookMutation.isPending}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-surface-muted)] transition-all cursor-pointer border border-[var(--border-subtle)] bg-transparent"
              >
                {t("bookModalBack")}
              </button>
              {bookingTarget.classSessionId &&
                bookingTarget.price !== null &&
                bookingTarget.price !== undefined &&
                bookingTarget.price > 0 &&
                bookingTarget.availableSpots !== 0 && (
                  <a
                    href={`/book/${encodeURIComponent(bookingTarget.classSessionId)}`}
                    className="px-4 py-2 rounded-xl text-xs font-bold border border-[var(--border-default)] text-[var(--text-primary)]"
                  >
                    {locale === "vi"
                      ? "Thanh toán buổi lẻ"
                      : "Pay for this class"}
                  </a>
                )}
              <button
                type="button"
                onClick={() => bookMutation.mutate(bookingTarget)}
                disabled={bookMutation.isPending}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-[var(--brand-primary)] hover:bg-[var(--brand-primary-hover)] text-white transition-all cursor-pointer border-none shadow-xs flex items-center gap-1.5"
              >
                {bookMutation.isPending ? (
                  <>
                    <SpinnerGap size={14} className="animate-spin" />
                    <span>{t("booking")}</span>
                  </>
                ) : (
                  <>
                    <CalendarCheck size={14} weight="bold" />
                    <span>{t("bookModalConfirm")}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
