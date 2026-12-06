/**
 * Classes Schedule Screen for STUVIN Mobile App
 *
 * 7-day date selector, category filters, class cards with real-time spots,
 * 1-touch booking with credit deduction, and waitlist queue management.
 */

import { useState, useCallback, useRef, useEffect } from "react";
import {
  View,
  Text,
  Pressable,
  ScrollView,
  FlatList,
  RefreshControl,
  ActivityIndicator,
  Alert,
  StyleSheet,
  useColorScheme,
} from "react-native";
import { mobileApiClient } from "../services/api";
import { type CustomerClassCatalogItem } from "@stuvin/api-client";
import { useCursorResource } from "../services/use-cursor-resource";
import {
  createOperationId,
  executeIdempotentMutation,
} from "../services/idempotency";
import { tenantService } from "../services/tenant";
import { authService } from "../services/auth";
import { StuvinIcon } from "../components/StuvinIcon";
import { type AppScreen, type RouteParams } from "../navigation/routes";

export interface ClassesScheduleScreenProps {
  initialCategory?: "PRIVATE_CLASS" | undefined;
  onNavigate: (screen: AppScreen, params?: RouteParams) => void;
  onBack?: () => void;
}

interface ClassItem {
  id: string;
  classSessionId: string;
  name: string;
  category: string;
  isPrivate: boolean;
  enableWaitlist: boolean;
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
  teacherName: string;
  roomName: string;
  capacity: number | null;
  bookedCount: number;
  availableSpots: number | null;
  isFull: boolean;
  bookedByMe: boolean;
  description: string | null;
  price: number | null;
  currency: string;
  timezone: string;
}
const occurrenceKey = (item: CustomerClassCatalogItem) => item.classSessionId;
function studioDay(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const part = (type: string) =>
    parts.find((item) => item.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function ClassesScheduleScreen({
  initialCategory,
  onNavigate,
  onBack,
}: ClassesScheduleScreenProps) {
  const isDarkMode = useColorScheme() === "dark";
  const activeTenant = tenantService.getActiveTenant();

  const [selectedDateIndex, setSelectedDateIndex] = useState<number>(0);
  const [selectedCategory, setSelectedCategory] = useState<string>(
    initialCategory || "ALL",
  );
  const [bookingIdInProgress, setBookingIdInProgress] = useState<string | null>(
    null,
  );
  const {
    items: catalog,
    loading,
    error: loadError,
    nextCursor,
    refresh: loadClasses,
    loadMore,
    scope,
  } = useCursorResource<CustomerClassCatalogItem>(
    useCallback(async (cursor, signal) => {
      const response = await mobileApiClient.portal.classes({
        ...(cursor ? { cursor } : {}),
        signal,
      });
      return { items: response.classes, nextCursor: response.nextCursor };
    }, []),
    "",
    occurrenceKey,
  );
  const bookingLock = useRef(false),
    attempts = useRef(new Map<string, string>()),
    bookingController = useRef<AbortController | null>(null);
  useEffect(() => {
    bookingLock.current = false;
    attempts.current.clear();
    setBookingIdInProgress(null);
    return () => {
      bookingController.current?.abort();
    };
  }, [scope]);
  const classesList: ClassItem[] = catalog.map((c) => ({
    id: c.id,
    classSessionId: c.classSessionId,
    name: c.name,
    category: c.discipline.toUpperCase(),
    isPrivate: c.isPrivate || c.classType === "PRIVATE_CLASS",
    enableWaitlist: c.enableWaitlist,
    startsAt: c.startAt,
    endsAt: c.endAt,
    durationMinutes: Math.round(
      (new Date(c.endAt).getTime() - new Date(c.startAt).getTime()) / 60000,
    ),
    teacherName: c.teacher?.fullName ?? "Chưa phân công",
    roomName: c.locationProvidedAfterBooking
      ? "Studio sẽ gửi riêng địa điểm"
      : (c.room?.name ?? c.location?.name ?? "Chưa có thông tin địa điểm"),
    capacity: c.maxCapacity,
    bookedCount: c.bookedCount,
    availableSpots: c.availableSpots,
    isFull: c.isWaitlist,
    bookedByMe: c.bookedByMe,
    description: c.description,
    price: c.price,
    currency: c.currency,
    timezone: c.timezone,
  }));
  const catalogTimezone = catalog[0]?.timezone;

  // Calendar days follow the selected studio even across DST boundaries.
  const today = catalogTimezone
    ? studioDay(new Date(), catalogTimezone)
    : new Date().toLocaleDateString("en-CA");
  const dateStrip = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(`${today}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + i);
    return {
      isoDate: d.toISOString().slice(0, 10),
      dayName:
        i === 0
          ? "Hôm nay"
          : i === 1
            ? "Ngày mai"
            : d.toLocaleDateString("vi-VN", {
                weekday: "short",
                timeZone: "UTC",
              }),
      dateNum: d.getUTCDate(),
      monthNum: d.getUTCMonth() + 1,
    };
  });

  async function handleBookClass(item: ClassItem) {
    if (
      bookingLock.current ||
      item.bookedByMe ||
      (item.isFull && !item.enableWaitlist)
    )
      return;
    bookingLock.current = true;
    setBookingIdInProgress(item.classSessionId);
    const intent = `${scope}:${item.classSessionId}`;
    const opId =
      attempts.current.get(intent) ?? createOperationId("schedule_book");
    attempts.current.set(intent, opId);
    const controller = new AbortController(),
      generation = authService.getActiveGeneration(),
      tenantId = authService.getActiveTenantId();
    bookingController.current = controller;
    try {
      const res = await executeIdempotentMutation(opId, (key) => {
        if (
          controller.signal.aborted ||
          generation !== authService.getActiveGeneration() ||
          tenantId !== authService.getActiveTenantId()
        )
          throw new Error("Yêu cầu đặt lớp đã bị hủy do thay đổi studio.");
        return mobileApiClient.portal.bookClass(item.id, {
          ...(item.classSessionId
            ? { classSessionId: item.classSessionId }
            : {}),
          idempotencyKey: key,
          paymentMode: item.price === 0 ? "DROP_IN" : "CREDIT",
          signal: controller.signal,
        });
      });
      if (controller.signal.aborted) return;
      if (res?.success === true) {
        attempts.current.delete(intent);
        Alert.alert(
          res.isWaitlist ? "Đã vào danh sách chờ" : "Đặt chỗ thành công",
          res.message || `Đã ghi nhận đặt chỗ lớp ${item.name}.`,
          [
            {
              text: "Xem Lịch Của Tôi",
              onPress: () => onNavigate("CustomerBookings"),
            },
            { text: "Tiếp Tục Đặt Lớp", style: "cancel" },
          ],
        );
        void loadClasses();
      } else {
        Alert.alert(
          "Không thể đặt chỗ",
          res?.message || "Vui lòng kiểm tra lại số buổi còn lại.",
        );
      }
    } catch (error) {
      if (!controller.signal.aborted)
        Alert.alert(
          "Không thể đặt chỗ",
          error instanceof Error
            ? error.message
            : "Vui lòng thử lại hoặc liên hệ studio.",
        );
    } finally {
      if (!controller.signal.aborted) {
        bookingLock.current = false;
        setBookingIdInProgress(null);
      }
    }
  }

  const categories = [
    { id: "ALL", label: "Tất cả" },
    { id: "REFORMER", label: "Reformer" },
    { id: "YOGA", label: "Yoga" },
    { id: "PRIVATE_CLASS", label: "Lớp riêng tư của tôi" },
  ];

  const filteredClasses = classesList.filter((c) => {
    const selected = dateStrip[selectedDateIndex]?.isoDate;
    if (!selected || studioDay(new Date(c.startsAt), c.timezone) !== selected)
      return false;
    if (selectedCategory === "ALL") return true;
    if (selectedCategory === "PRIVATE_CLASS") return c.isPrivate;
    return c.category === selectedCategory && !c.isPrivate;
  });

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: isDarkMode ? "#0f172a" : "#f8fafc" },
      ]}
    >
      {/* Top Header */}
      <View
        style={[
          styles.header,
          {
            backgroundColor: isDarkMode ? "#1e293b" : "#ffffff",
            borderBottomColor: isDarkMode ? "#334155" : "#e2e8f0",
          },
        ]}
      >
        <View style={styles.headerRow}>
          {onBack && (
            <Pressable onPress={onBack} style={styles.backBtn}>
              <Text style={styles.backText}>❮</Text>
            </Pressable>
          )}
          <View style={{ flex: 1 }}>
            <Text
              style={[
                styles.headerTitle,
                { color: isDarkMode ? "#f8fafc" : "#0f172a" },
              ]}
            >
              Thời Khóa Biểu Lớp Học
            </Text>
            <Text
              style={[
                styles.headerSub,
                { color: isDarkMode ? "#94a3b8" : "#64748b" },
              ]}
            >
              {activeTenant?.name || "Studio"}
            </Text>
          </View>

          <Pressable
            onPress={() => setSelectedCategory("PRIVATE_CLASS")}
            style={styles.bookPtBtn}
          >
            <Text style={styles.bookPtText}>Lớp riêng tư</Text>
          </Pressable>
        </View>

        {/* 7-Day Date Selector Strip */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.dateStrip}
        >
          {dateStrip.map((item, idx) => {
            const isSelected = selectedDateIndex === idx;
            return (
              <Pressable
                key={item.isoDate}
                onPress={() => setSelectedDateIndex(idx)}
                style={[
                  styles.dateChip,
                  isSelected && styles.dateChipActive,
                  {
                    backgroundColor: isSelected
                      ? "#4f46e5"
                      : isDarkMode
                        ? "#0f172a"
                        : "#f1f5f9",
                    borderColor: isSelected
                      ? "#4f46e5"
                      : isDarkMode
                        ? "#334155"
                        : "#cbd5e1",
                  },
                ]}
              >
                <Text
                  style={[
                    styles.dateDayName,
                    {
                      color: isSelected
                        ? "#e0e7ff"
                        : isDarkMode
                          ? "#94a3b8"
                          : "#64748b",
                    },
                  ]}
                >
                  {item.dayName}
                </Text>
                <Text
                  style={[
                    styles.dateNum,
                    {
                      color: isSelected
                        ? "#ffffff"
                        : isDarkMode
                          ? "#f8fafc"
                          : "#0f172a",
                    },
                  ]}
                >
                  {item.dateNum}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Category Pills */}
        <View style={styles.categoriesRow}>
          {categories.map((cat) => {
            const isSel = selectedCategory === cat.id;
            return (
              <Pressable
                key={cat.id}
                onPress={() => setSelectedCategory(cat.id)}
                style={[
                  styles.categoryPill,
                  isSel && styles.categoryPillActive,
                  {
                    borderColor: isSel
                      ? "#4f46e5"
                      : isDarkMode
                        ? "#334155"
                        : "#cbd5e1",
                  },
                ]}
              >
                <Text
                  style={[
                    styles.categoryText,
                    isSel && styles.categoryTextActive,
                    {
                      color: isSel
                        ? "#4f46e5"
                        : isDarkMode
                          ? "#cbd5e1"
                          : "#475569",
                    },
                  ]}
                >
                  {cat.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* Class Schedule Cards List */}
      <FlatList
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={loading && classesList.length === 0}
            onRefresh={loadClasses}
          />
        }
        data={filteredClasses}
        keyExtractor={(item) => item.classSessionId}
        ListHeaderComponent={
          loadError ? (
            <Text accessibilityRole="alert" style={styles.errorText}>
              {loadError}
            </Text>
          ) : null
        }
        ListFooterComponent={
          nextCursor || loadError ? (
            <Pressable
              disabled={loading}
              onPress={nextCursor ? loadMore : loadClasses}
            >
              <Text style={styles.emptyTitle}>
                {loading ? "Đang tải…" : loadError ? "Thử lại" : "Xem thêm lớp"}
              </Text>
            </Pressable>
          ) : null
        }
        renderItem={({ item }) => {
          const isBookingThis =
            bookingIdInProgress === (item.classSessionId || item.id);
          const privateCapacityMissing =
            item.isPrivate && (!item.capacity || item.capacity < 1);
          return (
            <View
              key={item.classSessionId || item.id}
              style={[
                styles.classCard,
                {
                  backgroundColor: isDarkMode ? "#1e293b" : "#ffffff",
                  borderColor: isDarkMode ? "#334155" : "#e2e8f0",
                },
              ]}
            >
              <View style={styles.classCardHeader}>
                {/* Time Column */}
                <View style={styles.timeCol}>
                  <Text
                    style={[
                      styles.startTime,
                      { color: isDarkMode ? "#f8fafc" : "#0f172a" },
                    ]}
                  >
                    {new Date(item.startsAt).toLocaleTimeString("vi-VN", {
                      hour: "2-digit",
                      minute: "2-digit",
                      timeZone: item.timezone,
                    })}
                  </Text>
                  <Text
                    style={[
                      styles.durationText,
                      { color: isDarkMode ? "#94a3b8" : "#64748b" },
                    ]}
                  >
                    {item.durationMinutes} phút · {item.timezone}
                  </Text>
                </View>

                {/* Info Column */}
                <View style={{ flex: 1 }}>
                  <Text
                    style={[
                      styles.className,
                      { color: isDarkMode ? "#f8fafc" : "#0f172a" },
                    ]}
                  >
                    {item.name}
                  </Text>
                  <Text
                    style={[
                      styles.coachText,
                      { color: isDarkMode ? "#cbd5e1" : "#475569" },
                    ]}
                  >
                    {item.price == null
                      ? "Giá chưa được thiết lập"
                      : item.price === 0
                        ? "Miễn phí"
                        : new Intl.NumberFormat("vi-VN", {
                            style: "currency",
                            currency: item.currency,
                          }).format(item.price)}
                  </Text>
                  {item.isPrivate && (
                    <Text style={styles.coachText}>
                      {privateCapacityMissing
                        ? "Lớp riêng tư · Chưa thiết lập sĩ số"
                        : `Lớp riêng tư · ${item.capacity} chỗ`}
                    </Text>
                  )}
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginVertical: 1 }}>
                    <StuvinIcon name="User" size={13} color={isDarkMode ? "#cbd5e1" : "#475569"} />
                    <Text
                      style={[
                        styles.coachText,
                        { color: isDarkMode ? "#cbd5e1" : "#475569" },
                      ]}
                    >
                      {item.teacherName}
                    </Text>
                  </View>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginVertical: 1 }}>
                    <StuvinIcon name="MapPin" size={13} color={isDarkMode ? "#94a3b8" : "#64748b"} />
                    <Text
                      style={[
                        styles.roomText,
                        { color: isDarkMode ? "#94a3b8" : "#64748b" },
                      ]}
                    >
                      {item.roomName}
                    </Text>
                  </View>
                </View>

                {/* Spot & Credit Pill */}
                <View style={styles.metaCol}>
                  <View
                    style={[
                      styles.spotBadge,
                      {
                        backgroundColor: item.isFull ? "#fee2e2" : "#dcfce7",
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.spotText,
                        { color: item.isFull ? "#b91c1c" : "#15803d" },
                      ]}
                    >
                      {privateCapacityMissing
                        ? "Chưa mở đặt chỗ"
                        : item.isFull
                          ? "Hết chỗ"
                          : item.availableSpots == null
                            ? "Không giới hạn"
                            : `Còn ${item.availableSpots} chỗ`}
                    </Text>
                  </View>
                </View>
              </View>

              {item.description && (
                <Text
                  style={[
                    styles.classDesc,
                    { color: isDarkMode ? "#94a3b8" : "#64748b" },
                  ]}
                  numberOfLines={2}
                >
                  {item.description}
                </Text>
              )}

              {/* Action Buttons */}
              <View style={styles.cardActionsRow}>
                <Pressable
                  onPress={() =>
                    onNavigate("ClassDetailModal", {
                      classScheduleId: item.id,
                      sessionId: item.classSessionId,
                    })
                  }
                  style={[
                    styles.detailBtn,
                    { borderColor: isDarkMode ? "#475569" : "#cbd5e1" },
                  ]}
                >
                  <Text
                    style={[
                      styles.detailBtnText,
                      { color: isDarkMode ? "#cbd5e1" : "#475569" },
                    ]}
                  >
                    Chi tiết
                  </Text>
                </Pressable>

                <Pressable
                  onPress={() => handleBookClass(item)}
                  disabled={
                    item.bookedByMe ||
                    isBookingThis ||
                    privateCapacityMissing ||
                    (item.isFull && !item.enableWaitlist)
                  }
                  style={[
                    styles.bookBtn,
                    item.isFull && styles.waitlistBtn,
                    { opacity: isBookingThis ? 0.8 : 1 },
                  ]}
                >
                  {isBookingThis ? (
                    <ActivityIndicator color="#ffffff" />
                  ) : (
                    <Text style={styles.bookBtnText}>
                      {item.bookedByMe
                        ? "Đã đặt chỗ"
                        : privateCapacityMissing
                          ? "Chưa mở đặt chỗ"
                          : item.isFull
                            ? item.enableWaitlist
                              ? "Vào hàng chờ"
                              : "Đã đầy"
                            : "Đặt chỗ ngay"}
                    </Text>
                  )}
                </Pressable>
              </View>
            </View>
          );
        }}
        ListEmptyComponent={
          !loading && !loadError ? (
            <View style={styles.emptyWrap}>
              <View style={{ marginBottom: 10 }}>
                <StuvinIcon name="Barbell" size={36} color={isDarkMode ? "#818cf8" : "#4f46e5"} />
              </View>
              <Text
                style={[
                  styles.emptyTitle,
                  { color: isDarkMode ? "#f8fafc" : "#0f172a" },
                ]}
              >
                Không có lớp trong ngày đã chọn
              </Text>
              <Text
                style={[
                  styles.emptySub,
                  { color: isDarkMode ? "#94a3b8" : "#64748b" },
                ]}
              >
                Hãy chọn ngày khác hoặc một loại lớp khác.
              </Text>
            </View>
          ) : null
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    paddingTop: 12,
    paddingHorizontal: 16,
    paddingBottom: 10,
    borderBottomWidth: 1,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 12,
  },
  backBtn: {
    marginRight: 10,
    padding: 4,
  },
  backText: {
    fontSize: 18,
    color: "#4f46e5",
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: "800",
  },
  headerSub: {
    fontSize: 12,
  },
  bookPtBtn: {
    backgroundColor: "#ede9fe",
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 14,
  },
  bookPtText: {
    color: "#4f46e5",
    fontSize: 12,
    fontWeight: "700",
  },
  dateStrip: {
    flexDirection: "row",
    gap: 8,
    paddingVertical: 4,
  },
  dateChip: {
    width: 60,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  dateChipActive: {
    shadowColor: "#4f46e5",
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 3,
  },
  dateDayName: {
    fontSize: 11,
    fontWeight: "600",
    marginBottom: 2,
  },
  dateNum: {
    fontSize: 16,
    fontWeight: "800",
  },
  categoriesRow: {
    flexDirection: "row",
    gap: 8,
    marginTop: 10,
  },
  categoryPill: {
    paddingVertical: 5,
    paddingHorizontal: 12,
    borderRadius: 14,
    borderWidth: 1,
  },
  categoryPillActive: {
    backgroundColor: "#ede9fe",
  },
  categoryText: {
    fontSize: 12,
    fontWeight: "600",
  },
  categoryTextActive: {
    color: "#4f46e5",
    fontWeight: "700",
  },
  listContent: {
    padding: 16,
    paddingBottom: 40,
  },
  errorText: {
    color: "#ef4444",
    textAlign: "center",
    paddingVertical: 12,
  },
  classCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    marginBottom: 12,
  },
  classCardHeader: {
    flexDirection: "row",
    gap: 12,
    alignItems: "flex-start",
  },
  timeCol: {
    alignItems: "center",
    width: 50,
  },
  startTime: {
    fontSize: 16,
    fontWeight: "800",
  },
  durationText: {
    fontSize: 11,
    marginTop: 2,
  },
  className: {
    fontSize: 15,
    fontWeight: "700",
  },
  coachText: {
    fontSize: 12,
    marginTop: 3,
  },
  roomText: {
    fontSize: 11,
    marginTop: 2,
  },
  metaCol: {
    alignItems: "flex-end",
  },
  spotBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    marginBottom: 4,
  },
  spotText: {
    fontSize: 11,
    fontWeight: "700",
  },
  creditReq: {
    fontSize: 11,
    fontWeight: "700",
  },
  classDesc: {
    fontSize: 12,
    lineHeight: 16,
    marginTop: 8,
  },
  cardActionsRow: {
    flexDirection: "row",
    gap: 10,
    marginTop: 12,
    borderTopWidth: 1,
    borderTopColor: "#f1f5f9",
    paddingTop: 10,
  },
  detailBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  detailBtnText: {
    fontSize: 13,
    fontWeight: "600",
  },
  bookBtn: {
    flex: 2,
    backgroundColor: "#4f46e5",
    paddingVertical: 8,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  waitlistBtn: {
    backgroundColor: "#f59e0b",
  },
  bookBtnText: {
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "700",
  },
  emptyWrap: {
    alignItems: "center",
    paddingVertical: 40,
  },
  emptyEmoji: {
    fontSize: 40,
    marginBottom: 8,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: "700",
  },
  emptySub: {
    fontSize: 13,
    marginTop: 4,
    textAlign: "center",
  },
});
