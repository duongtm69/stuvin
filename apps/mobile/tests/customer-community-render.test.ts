import { createElement, type ReactNode, type ReactElement } from "react";
import { Pressable, TextInput } from "react-native";
import {
  act,
  create,
  type ReactTestInstance,
  type ReactTestRenderer,
} from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authService } from "../src/services/auth";
import { CustomerCommunityScreen } from "../src/screens/CustomerCommunityScreen";
import { CustomerPostDetailScreen } from "../src/screens/CustomerPostDetailScreen";
import { ClassesScheduleScreen } from "../src/screens/ClassesScheduleScreen";
import type {
  CommunityPostDetail,
  CustomerClassCatalogItem,
} from "@stuvin/api-client";

// React Native host controls are rendered in Node; these cases do not certify a device build.
vi.mock("react-native", async (importOriginal) => {
  const hosts = await importOriginal<Record<string, unknown>>();
  const { createElement: element } = await import("react");
  return {
    ...hosts,
    RefreshControl: "RefreshControl",
    Alert: { alert: vi.fn() },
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
const post: CommunityPostDetail = {
  id: "post-a",
  organizationId: "org-a",
  title: "STUVIN Published title",
  body: "STUVIN selected revision body",
  bodyFormat: "TEXT",
  revisionNumber: 2,
  publishedAt: "2026-10-18T10:00:00.000Z",
  audiences: [{ audienceType: "ALL_ACTIVE_CUSTOMERS", accessTierId: null }],
  commentCount: 2,
  reactionCount: 7,
  myReaction: null,
  attachments: [],
};
const classRow: CustomerClassCatalogItem = {
  id: "schedule-a",
  classSessionId: "occurrence-a",
  name: "STUVIN Private Class",
  description: null,
  discipline: "PILATES",
  classType: "PRIVATE_CLASS",
  isPrivate: true,
  startAt: "2026-10-19T02:00:00.000Z",
  endAt: "2026-10-19T03:00:00.000Z",
  maxCapacity: 5,
  bookedCount: 1,
  availableSpots: 4,
  isWaitlist: false,
  bookedByMe: false,
  enableWaitlist: false,
  price: 125,
  currency: "AUD",
  timezone: "America/Los_Angeles",
  locationProvidedAfterBooking: true,
  teacher: null,
  room: null,
  location: null,
  studio: { id: "org-a", name: "STUVIN Studio", slug: "studio", logo: null },
  studioName: "STUVIN Studio",
  studioSlug: "studio",
  studioLogo: null,
};
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
let tree: ReactTestRenderer | undefined;
function text(node: ReactTestInstance): string {
  return node.children
    .map((child) => (typeof child === "string" ? child : text(child)))
    .join("");
}
function button(label: string) {
  return tree!.root.findAll(
    (node) =>
      node.type === Pressable &&
      (text(node).includes(label) || node.props.accessibilityLabel === label),
  )[0]!;
}
async function mount(component: ReactElement) {
  await act(async () => {
    tree = create(component);
  });
}
const comments = [
  {
    id: "comment-a",
    postId: post.id,
    authorName: "STUVIN Member",
    isStaff: false,
    body: "STUVIN parent comment",
    status: "VISIBLE",
    parentCommentId: null,
    createdAt: post.publishedAt,
    replies: [
      {
        id: "reply-a",
        postId: post.id,
        authorName: "STUVIN Reply Member",
        isStaff: false,
        body: "STUVIN reply body",
        status: "VISIBLE",
        parentCommentId: "comment-a",
        createdAt: post.publishedAt,
        replies: [],
      },
    ],
  },
];
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-10-19T01:00:00.000Z"));
  authService.incrementGeneration();
  authService.setSessionForTest(
    {
      id: "member-a",
      name: "STUVIN Member",
      email: "member@example.invalid",
      role: "MEMBER",
      permissions: [],
    },
    [{ id: "org-a", name: "STUVIN Studio", slug: "studio", role: "MEMBER" }],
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

describe("Native customer screens through the SDK with explicit HTTP response doubles", () => {
  it("renders actual feed fields, appends the cursor page and navigates by the selected post", async () => {
    const send = vi.fn(async (url: string) =>
      json({
        data: new URL(url).searchParams.has("cursor")
          ? {
              items: [{ ...post, id: "post-b", title: "STUVIN Second page" }],
              nextCursor: null,
              hasMore: false,
            }
          : { items: [post], nextCursor: "cursor-b", hasMore: true },
      }),
    );
    vi.stubGlobal("fetch", send);
    const navigate = vi.fn();
    await mount(
      createElement(CustomerCommunityScreen, { onNavigate: navigate }),
    );
    expect(text(tree!.root)).toContain(post.body);
    expect(text(tree!.root)).toContain("2 bình luận");
    expect(text(tree!.root)).toContain("7");
    await act(async () => {
      await button("Xem thêm bài viết").props.onPress();
    });
    expect(new URL(send.mock.calls[1]![0]).searchParams.get("cursor")).toBe(
      "cursor-b",
    );
    expect(text(tree!.root)).toContain("STUVIN Second page");
    await act(async () => {
      button("STUVIN Second page").props.onPress();
    });
    expect(navigate).toHaveBeenCalledWith("CustomerPostDetail", {
      postId: "post-b",
    });
  });
  it("renders the selected revision and nested comments, then reuses one comment key after a lost response", async () => {
    const first = deferred<Response>(),
      writes: RequestInit[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, options: RequestInit) => {
        if (options.method === "POST") {
          writes.push(options);
          return writes.length === 1
            ? first.promise
            : json({ data: { id: "saved", body: "STUVIN comment intent" } });
        }
        return json({
          data: new URL(url).pathname.endsWith("/comments") ? comments : post,
        });
      }),
    );
    await mount(createElement(CustomerPostDetailScreen, { postId: post.id }));
    expect(text(tree!.root)).toContain(post.body);
    expect(text(tree!.root)).toContain("STUVIN Reply Member");
    expect(text(tree!.root)).toContain("STUVIN reply body");
    await act(async () => {
      tree!.root
        .findByType(TextInput)
        .props.onChangeText("  STUVIN comment intent  ");
    });
    const send = button("Gửi bình luận");
    let pending!: Promise<void>;
    await act(async () => {
      pending = send.props.onPress();
      void send.props.onPress();
    });
    expect(writes).toHaveLength(1);
    await act(async () => {
      first.reject(new TypeError("Connection lost"));
      await pending;
    });
    expect(text(tree!.root)).toContain("Connection lost");
    await act(async () => {
      await button("Gửi bình luận").props.onPress();
    });
    expect(writes).toHaveLength(2);
    expect(new Headers(writes[0]!.headers).get("Idempotency-Key")).toBe(
      new Headers(writes[1]!.headers).get("Idempotency-Key"),
    );
    expect(new Headers(writes[0]!.headers).get("Idempotency-Key")).toBeTruthy();
    expect(JSON.parse(writes[1]!.body as string)).toEqual({
      body: "STUVIN comment intent",
    });
    expect(tree!.root.findByType(TextInput).props.value).toBe("");
  });
  it("sends a desired reaction and removes it with null after the refreshed server state", async () => {
    let reaction: "LIKE" | null = null;
    const writes: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, options: RequestInit) => {
        if (options.method === "POST") {
          const body = JSON.parse(options.body as string);
          reaction = body.type;
          writes.push(body);
          return json({ data: { activeReaction: reaction } });
        }
        return json({
          data: new URL(url).pathname.endsWith("/comments")
            ? []
            : { ...post, myReaction: reaction },
        });
      }),
    );
    await mount(createElement(CustomerPostDetailScreen, { postId: post.id }));
    await act(async () => {
      await button("Thích bài viết").props.onPress();
    });
    await act(async () => {
      await button("Bỏ thích bài viết").props.onPress();
    });
    expect(writes).toEqual([{ type: "LIKE" }, { type: null }]);
  });
  it("renders studio currency/timezone and configurable Private Class capacity across cursor pages", async () => {
    const send = vi.fn(async (url: string) =>
      json({
        classes: [
          {
            ...classRow,
            ...(new URL(url).searchParams.has("cursor")
              ? {
                  classSessionId: "occurrence-b",
                  name: "STUVIN Second occurrence",
                }
              : {}),
          },
        ],
        nextCursor: new URL(url).searchParams.has("cursor")
          ? null
          : "next-occurrence",
        hasMore: !new URL(url).searchParams.has("cursor"),
      }),
    );
    vi.stubGlobal("fetch", send);
    await mount(createElement(ClassesScheduleScreen, { onNavigate: vi.fn() }));
    const rendered = text(tree!.root);
    expect(rendered).toContain("STUVIN Private Class");
    expect(rendered).toContain("5 chỗ");
    expect(rendered).toContain(
      new Intl.NumberFormat("vi-VN", {
        style: "currency",
        currency: "AUD",
      }).format(125),
    );
    expect(rendered).toContain("19:00");
    expect(rendered).toContain("Studio sẽ gửi riêng địa điểm");
    expect(rendered).not.toContain("1:1");
    await act(async () => {
      await button("Xem thêm lớp").props.onPress();
    });
    expect(text(tree!.root)).toContain("STUVIN Second occurrence");
    expect(text(tree!.root)).toContain("STUVIN Private Class");
  });
  it.each([0, 125])(
    "books an occurrence once on repeated taps with the correct payment mode for price %s",
    async (price) => {
      const waiting = deferred<Response>(),
        writes: RequestInit[] = [];
      vi.stubGlobal(
        "fetch",
        vi.fn(async (_url: string, options: RequestInit) => {
          if (options.method === "POST") {
            writes.push(options);
            return waiting.promise;
          }
          return json({
            success: true,
            classes: [{ ...classRow, price }],
            nextCursor: null,
          });
        }),
      );
      const navigate = vi.fn();
      await mount(
        createElement(ClassesScheduleScreen, { onNavigate: navigate }),
      );
      await act(async () => {
        button("Chi tiết").props.onPress();
      });
      expect(navigate).toHaveBeenCalledWith("ClassDetailModal", {
        classScheduleId: "schedule-a",
        sessionId: "occurrence-a",
      });
      const book = button("Đặt chỗ ngay");
      let pending!: Promise<void>;
      await act(async () => {
        pending = book.props.onPress();
        void book.props.onPress();
      });
      expect(writes).toHaveLength(1);
      expect(JSON.parse(writes[0]!.body as string)).toEqual({
        classScheduleId: "schedule-a",
        classSessionId: "occurrence-a",
        paymentMode: price === 0 ? "DROP_IN" : "CREDIT",
      });
      expect(
        new Headers(writes[0]!.headers).get("Idempotency-Key"),
      ).toBeTruthy();
      await act(async () => {
        waiting.resolve(
          json({
            success: true,
            message: "STUVIN saved booking",
            bookingId: "booking-a",
            status: "ACTIVE",
            isWaitlist: false,
          }),
        );
        await pending;
      });
    },
  );
});
