import { createElement, type ReactNode } from "react";
import {
  act,
  create,
  type ReactTestInstance,
  type ReactTestRenderer,
} from "react-test-renderer";
import { Pressable, Alert } from "react-native";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type CustomerBooking } from "@stuvin/api-client";
import { authService } from "../src/services/auth";
import { tenantService } from "../src/services/tenant";
import { CustomerBookingsScreen } from "../src/screens/CustomerBookingsScreen";
import { secureStorage } from '../src/services/storage';

vi.mock("react-native", async (original) => {
  const hosts = await original<Record<string, unknown>>(),
    { createElement: element } = await import("react");
  return {
    ...hosts,
    Alert: { alert: vi.fn() },
    RefreshControl: "RefreshControl",
    FlatList: ({
      data,
      renderItem,
      ListHeaderComponent,
      ListFooterComponent,
      ListEmptyComponent,
    }: {
      data: unknown[];
      renderItem: (info: { item: unknown; index: number }) => ReactNode;
      ListHeaderComponent?: ReactNode;
      ListFooterComponent?: ReactNode;
      ListEmptyComponent?: ReactNode;
    }) =>
      element(
        "FlatList",
        {},
        ListHeaderComponent,
        data.length
          ? data.map((item, index) =>
              element("Row", { key: index }, renderItem({ item, index })),
            )
          : ListEmptyComponent,
        ListFooterComponent,
      ),
  };
});
const booking: CustomerBooking = {
  id: "booking-a",
  type: "APPOINTMENT",
  title: "STUVIN Requested Service",
  description: null,
  status: "REQUESTED",
  displayStatus: "REQUESTED",
  startAt: "2026-10-20T03:00:00.000Z",
  endAt: "2026-10-20T04:00:00.000Z",
  timezone: "Australia/Sydney",
  currency: "AUD",
  organizationId: "org-a",
  studioName: "STUVIN Studio",
  studioLogo: null,
  isUpcoming: true,
  canCancel: true,
  holdExpiresAt: null,
  durationMinutes: 60,
  priceAmount: "125.0000",
  teacherName: "STUVIN Coach",
  teacherAvatar: null,
  roomName: null,
  locationName: null,
  locationAddress: null,
  locationProvidedAfterBooking: true,
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
const text = (node: ReactTestInstance): string =>
  node.children
    .map((child) => (typeof child === "string" ? child : text(child)))
    .join("");
const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => {
    resolve = yes;
  });
  return { promise, resolve };
};
let tree: ReactTestRenderer | undefined;
const button = (label: string) =>
  tree!.root.findAll(
    (node) => node.type === Pressable && text(node).includes(label),
  )[0]!;
async function mount() {
  await act(async () => {
    tree = create(createElement(CustomerBookingsScreen));
  });
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-19T00:00:00Z"));
  authService.incrementGeneration();
  authService.setSessionForTest(
    {
      id: "member-a",
      name: "STUVIN Member",
      email: "member@example.invalid",
      role: "MEMBER",
      permissions: [],
    },
    [
      { id: "org-a", name: "STUVIN Studio A", slug: "a", role: "MEMBER" },
      { id: "org-b", name: "STUVIN Studio B", slug: "b", role: "MEMBER" },
    ],
  );
});
afterEach(async () => {
  await act(async () => {
    tree?.unmount();
    tree = undefined;
    authService.setSessionForTest(null);
  });
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("Native bookings rendered from the typed SDK with explicit HTTP response doubles", () => {
  it("shows the stored request state and studio clock and loads subsequent cursor pages", async () => {
    const send = vi.fn(async (url: string) =>
      json({
        success: true,
        bookings: [
          new URL(url).searchParams.has("cursor")
            ? { ...booking, id: "booking-b", title: "STUVIN Next Page" }
            : booking,
        ],
        nextCursor: new URL(url).searchParams.has("cursor") ? null : "cursor-b",
        hasMore: !new URL(url).searchParams.has("cursor"),
      }),
    );
    vi.stubGlobal("fetch", send);
    await mount();
    expect(text(tree!.root)).toContain("14:00");
    expect(text(tree!.root)).toContain("Australia/Sydney");
    expect(text(tree!.root)).toContain("Chờ studio xác nhận");
    expect(text(tree!.root)).toContain("Studio sẽ gửi riêng địa điểm");
    expect(text(tree!.root)).not.toContain("Đã Giữ Chỗ");
    await act(async () => {
      await button("Xem thêm lịch đặt").props.onPress();
    });
    expect(new URL(send.mock.calls[1]![0]).searchParams.get("cursor")).toBe(
      "cursor-b",
    );
    expect(text(tree!.root)).toContain("STUVIN Next Page");
    expect(text(tree!.root)).toContain("STUVIN Requested Service");
  });
  it("keeps an old uncompleted request in history as requested and an expired hold as expired", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        json({
          success: true,
          bookings: [
            {
              ...booking,
              isUpcoming: false,
              canCancel: false,
              startAt: "2026-10-18T03:00:00Z",
            },
            {
              ...booking,
              id: "hold",
              title: "STUVIN Expired Hold",
              status: "HELD",
              displayStatus: "EXPIRED",
              isUpcoming: false,
              canCancel: false,
            },
          ],
          nextCursor: null,
          hasMore: false,
        }),
      ),
    );
    await mount();
    await act(async () => {
      button("Lịch sử").props.onPress();
    });
    expect(text(tree!.root)).toContain("Chờ studio xác nhận");
    expect(text(tree!.root)).toContain("Hết hạn giữ lịch");
    expect(text(tree!.root)).not.toContain("Đã hoàn thành");
    expect(
      tree!.root.findAll(
        (node) => node.type === Pressable && text(node) === "Hủy đặt chỗ",
      ),
    ).toHaveLength(0);
  });
  it("renders a permission failure as an error with retry rather than a successful empty schedule", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        json(
          { error: "Portal access revoked", code: "STUDIO_ACCESS_DENIED" },
          403,
        ),
      ),
    );
    await mount();
    expect(text(tree!.root)).toContain("Portal access revoked");
    expect(text(tree!.root)).toContain("Thử lại");
    expect(text(tree!.root)).not.toContain("Không có lịch sắp tới");
  });
  it("sends the appointment identifier to cancel and refreshes the actual returned booking state", async () => {
    let cancelled = false;
    const writes: RequestInit[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, options: RequestInit) => {
        if (options.method === "POST") {
          writes.push(options);
          cancelled = true;
          return json({
            success: true,
            message: "STUVIN actual cancellation response",
          });
        }
        return json({
          success: true,
          bookings: [
            {
              ...booking,
              status: cancelled ? "CANCELLED" : booking.status,
              displayStatus: cancelled ? "CANCELLED" : booking.displayStatus,
              isUpcoming: !cancelled,
              canCancel: !cancelled,
            },
          ],
          nextCursor: null,
          hasMore: false,
        });
      }),
    );
    await mount();
    await act(async () => {
      button("Hủy đặt chỗ").props.onPress();
    });
    const confirm = vi
      .mocked(Alert.alert)
      .mock.calls.at(-1)?.[2]
      ?.find((item) => item.text === "Hủy đặt chỗ");
    expect(confirm).toBeTruthy();
    await act(async () => {
      await confirm!.onPress?.();
    });
    expect(writes).toHaveLength(1);
    expect(JSON.parse(writes[0]!.body as string)).toEqual({
      appointmentId: booking.id,
    });
    await act(async () => {
      button("Lịch sử").props.onPress();
    });
    expect(text(tree!.root)).toContain("Đã hủy");
    expect(text(tree!.root)).not.toContain("Chờ studio xác nhận");
  });
  it("discards an old studio page after an actual tenant switch even when transport ignores abort", async () => {
    const old = deferred<Response>();
    const send = vi.fn(async (url: string) =>
      new URL(url).hostname.startsWith("a.")
        ? old.promise
        : json({
            success: true,
            bookings: [
              { ...booking, id: "studio-b", title: "STUVIN Current Studio B" },
            ],
            nextCursor: null,
            hasMore: false,
          }),
    );
    vi.stubGlobal("fetch", send);
    await mount();
    await act(async () => {
      await tenantService.switchTenant("org-b");
    });
    await act(async () => {
      old.resolve(
        json({
          success: true,
          bookings: [booking],
          nextCursor: null,
          hasMore: false,
        }),
      );
      await old.promise;
    });
    expect(text(tree!.root)).toContain("STUVIN Current Studio B");
    expect(text(tree!.root)).not.toContain("STUVIN Requested Service");
  });
  it('does not submit an old cancellation confirmation after the generation changes before React renders', async () => {
    const send = vi.fn(async () => json({ success: true, bookings: [booking], nextCursor: null, hasMore: false })); vi.stubGlobal('fetch', send)
    await mount(); await act(async () => { button('Hủy đặt chỗ').props.onPress() })
    const confirm = vi.mocked(Alert.alert).mock.calls.at(-1)?.[2]?.find(item => item.text === 'Hủy đặt chỗ')
    expect(confirm?.onPress).toBeTruthy()
    await act(async () => { authService.incrementGeneration(); await confirm!.onPress?.() })
    expect(send).toHaveBeenCalledTimes(1)
  })
  it('opens Appointment checkout with the current server session and rejects an old booking action after generation changes', async () => {
    authService.setSessionForTest(null)
    await secureStorage.setAuthToken('better-auth.session_token=declared-booking-navigation.signature')
    vi.stubGlobal('fetch', vi.fn(async (url: string) => new URL(url).pathname === '/api/mobile/session'
      ? json({ session: { id: 'server-session-a' }, user: { id: 'member-a', email: 'member@example.invalid', name: 'STUVIN Member' },
        memberships: [{ id: 'org-a', slug: 'a', name: 'STUVIN Studio A', role: 'MEMBER', featureFlags: {} }] })
      : json({ success: true, bookings: [booking], nextCursor: null, hasMore: false })))
    expect(await authService.restoreSession()).toBe(true)
    const onNavigate = vi.fn()
    await act(async () => { tree = create(createElement(CustomerBookingsScreen, { onNavigate })) })
    const open = button('Thanh toán / xem đơn').props.onPress
    await act(async () => { open() })
    expect(onNavigate).toHaveBeenCalledWith('AppointmentPayment', { appointmentId: booking.id, organizationId: 'org-a', viewerUserId: 'member-a',
      viewerSessionId: 'server-session-a', viewerGeneration: authService.getActiveGeneration() })
    await act(async () => { authService.incrementGeneration(); open() })
    expect(onNavigate).toHaveBeenCalledTimes(1)
    await secureStorage.clearAuthSecrets()
  })
});
