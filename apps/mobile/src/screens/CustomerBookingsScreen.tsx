/** Customer bookings use authorized cursor pages and stored booking status. */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  Pressable,
  FlatList,
  RefreshControl,
  ActivityIndicator,
  Alert,
  StyleSheet,
  useColorScheme,
} from "react-native";
import {
  customerBookingStatusLabel,
  type CustomerBooking,
} from "@stuvin/api-client";
import { mobileApiClient } from "../services/api";
import { authService } from "../services/auth";
import { currentNativeScope, useCursorResource } from "../services/use-cursor-resource";
import {
  createOperationId,
  executeIdempotentMutation,
} from "../services/idempotency";
import { calendarService } from "../services/calendar";
import { SegmentedControl } from "../components/SegmentedControl";
import { StuvinIcon } from "../components/StuvinIcon";
import { type AppScreen, type RouteParams } from "../navigation/routes";

export interface CustomerBookingsScreenProps {
  onNavigate?: (screen: AppScreen, params?: RouteParams) => void;
}
const bookingKey = (item: CustomerBooking) => `${item.type}:${item.id}`;
const statusOf = (item: CustomerBooking) => item.displayStatus;

export function CustomerBookingsScreen({
  onNavigate,
}: CustomerBookingsScreenProps) {
  const dark = useColorScheme() === "dark";
  const [activeTab, setActiveTab] = useState<"upcoming" | "past">("upcoming");
  const [cancelingId, setCancelingId] = useState<string | null>(null);
  const { items, loading, error, nextCursor, refresh, loadMore, scope } =
    useCursorResource<CustomerBooking>(
      useCallback(async (cursor, signal) => {
        const page = await mobileApiClient.portal.bookings({
          ...(cursor ? { cursor } : {}),
          signal,
        });
        return { items: page.bookings, nextCursor: page.nextCursor };
      }, []),
      "",
      bookingKey,
    );
  const liveScope = useRef(scope);
  liveScope.current = scope;
  const busy = useRef(false),
    controller = useRef<AbortController | null>(null),
    attempts = useRef(new Map<string, string>());
  useEffect(() => {
    busy.current = false;
    attempts.current.clear();
    setCancelingId(null);
    return () => controller.current?.abort();
  }, [scope]);
  const upcoming = items.filter((item) => item.isUpcoming),
    past = items.filter((item) => !item.isUpcoming);
  const visible = activeTab === "upcoming" ? upcoming : past;
  function addToCalendar(item: CustomerBooking) {
    void calendarService.openAddToCalendar({
      title: `${item.title} · ${customerBookingStatusLabel(statusOf(item))}`,
      description: item.studioName,
      location: item.locationProvidedAfterBooking
        ? ""
        : [item.locationName, item.roomName].filter(Boolean).join(" · "),
      startDate: item.startAt,
      endDate: item.endAt,
    });
  }
  function cancel(item: CustomerBooking) {
    if (!item.canCancel || busy.current || scope !== currentNativeScope() + ':') return;
    Alert.alert(
      "Xác nhận hủy đặt chỗ",
      `Hủy lịch ${item.title}? Quyền lợi được xử lý theo chính sách studio.`,
      [
        { text: "Giữ lại chỗ", style: "cancel" },
        {
          text: "Hủy đặt chỗ",
          style: "destructive",
          onPress: async () => {
            if (busy.current || scope !== liveScope.current || scope !== currentNativeScope() + ':') return;
            busy.current = true;
            const request = new AbortController();
            controller.current = request;
            const intent = `${scope}:${bookingKey(item)}`,
              key =
                attempts.current.get(intent) ??
                createOperationId("cancel_booking");
            attempts.current.set(intent, key);
            setCancelingId(bookingKey(item));
            try {
              const result = await executeIdempotentMutation(
                key,
                (idempotencyKey) => {
                  if (request.signal.aborted || scope !== liveScope.current || scope !== currentNativeScope() + ':')
                    throw new Error("Yêu cầu đã bị hủy.");
                  return mobileApiClient.portal.cancelBooking(item.id, {
                    type: item.type,
                    idempotencyKey,
                    signal: request.signal,
                  });
                },
                { maxRetries: 0 },
              );
              if (request.signal.aborted || scope !== currentNativeScope() + ':') return;
              if (!result.success)
                throw new Error(result.message || "Không thể hủy lịch.");
              attempts.current.delete(intent);
              await refresh();
              if (!request.signal.aborted)
                Alert.alert("Đã xử lý yêu cầu hủy", result.message);
            } catch (cause) {
              if (!request.signal.aborted)
                Alert.alert(
                  "Không thể hủy lịch",
                  cause instanceof Error ? cause.message : "Vui lòng thử lại.",
                );
            } finally {
              if (!request.signal.aborted) {
                busy.current = false;
                setCancelingId(null);
              }
            }
          },
        },
      ],
    );
  }
  return (
    <View
      style={[
        styles.container,
        { backgroundColor: dark ? "#0f172a" : "#f8fafc" },
      ]}
    >
      <View style={styles.header}>
        <Text
          style={[styles.headerTitle, { color: dark ? "#f8fafc" : "#0f172a" }]}
        >
          Lịch đặt của tôi
        </Text>
      </View>
      {onNavigate && <Pressable accessibilityRole="button" onPress={() => onNavigate('AppointmentBookingModal')} style={{paddingHorizontal:20,paddingVertical:12}}>
        <Text style={{color:dark?'#a5b4fc':'#4338ca',textDecorationLine:'underline'}}>Kiểm tra yêu cầu đặt lịch đã gửi</Text>
      </Pressable>}
      <SegmentedControl<"upcoming" | "past">
        options={[
          { id: "upcoming", label: "Sắp tới", badge: upcoming.length },
          { id: "past", label: "Lịch sử" },
        ]}
        selectedId={activeTab}
        onSelect={setActiveTab}
      />
      <FlatList
        data={visible}
        keyExtractor={bookingKey}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={loading && items.length === 0}
            onRefresh={refresh}
          />
        }
        ListHeaderComponent={
          error ? (
            <View>
              <Text accessibilityRole="alert" style={styles.errorText}>
                {error}
              </Text>
              <Pressable
                onPress={nextCursor ? loadMore : refresh}
                disabled={loading}
                style={styles.exploreBtn}
              >
                <Text style={styles.exploreBtnText}>Thử lại</Text>
              </Pressable>
            </View>
          ) : null
        }
        ListFooterComponent={
          <View>
            {nextCursor && (
              <Pressable
                onPress={loadMore}
                disabled={loading}
                style={styles.exploreBtn}
              >
                <Text style={styles.exploreBtnText}>
                  {loading ? "Đang tải…" : "Xem thêm lịch đặt"}
                </Text>
              </Pressable>
            )}
            <Text style={styles.emptySub}>
              Đã tải {items.length} lịch đặt. Giờ hiển thị theo múi giờ studio.
            </Text>
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator />
          ) : !error ? (
            <View style={styles.emptyWrap}>
              <View style={{ marginBottom: 12 }}>
                <StuvinIcon name="CalendarBlank" size={36} color={dark ? "#818cf8" : "#4f46e5"} />
              </View>
              <Text
                style={[
                  styles.emptyTitle,
                  { color: dark ? "#f8fafc" : "#0f172a" },
                ]}
              >
                {activeTab === "upcoming"
                  ? "Không có lịch sắp tới trong các trang đã tải"
                  : "Chưa có lịch sử trong các trang đã tải"}
              </Text>
              <Pressable
                onPress={() => onNavigate?.("ClassesSchedule")}
                style={styles.exploreBtn}
              >
                <Text style={styles.exploreBtnText}>Xem thời khóa biểu</Text>
              </Pressable>
            </View>
          ) : null
        }
        renderItem={({ item }) => (
          <View
            style={[
              styles.bookingCard,
              {
                backgroundColor: dark ? "#1e293b" : "#ffffff",
                borderColor: dark ? "#334155" : "#e2e8f0",
              },
            ]}
          >
            <Text
              style={[
                styles.className,
                { color: dark ? "#f8fafc" : "#0f172a" },
              ]}
            >
              {item.title}
            </Text>
            <Text style={styles.metaText}>
              {item.studioName} · {item.teacherName ?? "Chưa phân công"}
            </Text>
            <Text style={styles.timeText}>
              {new Date(item.startAt).toLocaleString("vi-VN", {
                timeZone: item.timezone,
                dateStyle: "medium",
                timeStyle: "short",
              })}{" "}
              · {item.timezone}
            </Text>
            <Text style={styles.metaText}>
              {item.locationProvidedAfterBooking
                ? "Studio sẽ gửi riêng địa điểm"
                : [item.locationName, item.roomName]
                    .filter(Boolean)
                    .join(" · ") || "Chưa có thông tin địa điểm"}
            </Text>
            <Text style={styles.statusText}>
              {customerBookingStatusLabel(statusOf(item))}
              {item.status === "WAITLISTED" && item.waitlistPosition
                ? ` (#${item.waitlistPosition})`
                : ""}
            </Text>
            {item.type === 'APPOINTMENT' && onNavigate ? <Pressable
              accessibilityRole="button"
              style={[styles.actionBtnSec, { minHeight: 48, justifyContent: 'center' }]}
              onPress={() => {
                const user = authService.getCurrentUser(), sessionId = authService.getCurrentSessionId()
                if (!user || !sessionId || authService.getActiveTenantId() !== item.organizationId || scope !== liveScope.current || scope !== currentNativeScope() + ':') return
                onNavigate('AppointmentPayment', { appointmentId: item.id, organizationId: item.organizationId,
                  viewerUserId: user.id, viewerSessionId: sessionId, viewerGeneration: authService.getActiveGeneration() })
              }}
            ><Text style={styles.actionBtnSecText}>Thanh toán / xem đơn</Text></Pressable> : null}
            {item.isUpcoming && (
              <View style={styles.cardActions}>
                <Pressable
                  onPress={() => addToCalendar(item)}
                  style={styles.actionBtnSec}
                >
                  <Text style={styles.actionBtnSecText}>Thêm vào lịch</Text>
                </Pressable>
                {item.canCancel && (
                  <Pressable
                    onPress={() => cancel(item)}
                    disabled={cancelingId !== null}
                    style={styles.actionBtnCancel}
                  >
                    <Text style={styles.actionBtnCancelText}>
                      {cancelingId === bookingKey(item)
                        ? "Đang hủy…"
                        : "Hủy đặt chỗ"}
                    </Text>
                  </Pressable>
                )}
              </View>
            )}
            {item.type === "CLASS" &&
              item.classScheduleId &&
              !item.isUpcoming && (
                <Pressable
                  onPress={() =>
                    onNavigate?.("ClassDetailModal", {
                      classScheduleId: item.classScheduleId!,
                    })
                  }
                  style={styles.actionBtnRebook}
                >
                  <Text style={styles.actionBtnRebookText}>Xem lớp</Text>
                </Pressable>
              )}
          </View>
        )}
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
    paddingBottom: 8,
    borderBottomWidth: 1,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: "800",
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
  bookingCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    marginBottom: 12,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  className: {
    fontSize: 16,
    fontWeight: "700",
  },
  metaText: {
    fontSize: 12,
    marginTop: 3,
  },
  timeText: {
    fontSize: 13,
    fontWeight: "700",
    marginTop: 4,
  },
  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
  },
  statusText: {
    fontSize: 11,
    fontWeight: "700",
  },
  cardActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 12,
    borderTopWidth: 1,
    borderTopColor: "#f1f5f9",
    paddingTop: 10,
  },
  actionBtnSec: {
    flex: 1,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  actionBtnSecText: {
    fontSize: 12,
    fontWeight: "600",
  },
  actionBtnCancel: {
    flex: 1,
    backgroundColor: "#fee2e2",
    paddingVertical: 7,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  actionBtnCancelText: {
    color: "#b91c1c",
    fontSize: 12,
    fontWeight: "700",
  },
  actionBtnRebook: {
    flex: 1,
    backgroundColor: "#4f46e5",
    paddingVertical: 7,
    borderRadius: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  actionBtnRebookText: {
    color: "#ffffff",
    fontSize: 12,
    fontWeight: "700",
  },
  emptyWrap: {
    alignItems: "center",
    paddingVertical: 40,
  },
  emptyIcon: {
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
    lineHeight: 18,
  },
  exploreBtn: {
    backgroundColor: "#4f46e5",
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 10,
    marginTop: 16,
  },
  exploreBtnText: {
    color: "#ffffff",
    fontSize: 13,
    fontWeight: "700",
  },
});
