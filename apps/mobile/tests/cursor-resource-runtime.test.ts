import { createElement } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authService } from "../src/services/auth";
import { tenantService } from "../src/services/tenant";
import {
  useCursorResource,
  type CursorPage,
} from "../src/services/use-cursor-resource";

interface Row {
  id: string;
  occurrenceId?: string;
}
type FetchPage = (
  cursor: string | null,
  signal: AbortSignal,
) => Promise<CursorPage<Row>>;
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
const memberships = [
  { id: "studio-a", name: "STUVIN Studio A", slug: "a", role: "MEMBER" },
  { id: "studio-b", name: "STUVIN Studio B", slug: "b", role: "MEMBER" },
];
const session = (id = "account-a") =>
  authService.setSessionForTest(
    {
      id,
      email: `${id}@example.invalid`,
      name: "STUVIN Test Member",
      role: "MEMBER",
      permissions: [],
    },
    memberships,
  );
const occurrenceKey = (row: Row) => row.occurrenceId ?? row.id;
let tree: ReactTestRenderer | undefined;
let current!: ReturnType<typeof useCursorResource<Row>>;
function Harness({
  fetchPage,
  identity = "",
  keyOf,
}: {
  fetchPage: FetchPage;
  identity?: string;
  keyOf?: (row: Row) => string;
}) {
  current = useCursorResource(fetchPage, identity, keyOf);
  return null;
}
async function mount(
  fetchPage: FetchPage,
  identity = "",
  keyOf?: (row: Row) => string,
) {
  await act(async () => {
    tree = create(
      createElement(Harness, {
        fetchPage,
        identity,
        ...(keyOf ? { keyOf } : {}),
      }),
    );
  });
}
beforeEach(() => {
  authService.incrementGeneration();
  session();
});
afterEach(async () => {
  await act(async () => {
    tree?.unmount();
    tree = undefined;
    authService.setSessionForTest(null);
  });
  vi.restoreAllMocks();
});

describe("Native cursor lifecycle with real React hooks and explicit page transport doubles", () => {
  it("appends occurrences sharing one schedule and prevents duplicate load-more taps", async () => {
    const next = deferred<CursorPage<Row>>();
    const fetchPage = vi
      .fn<FetchPage>()
      .mockResolvedValueOnce({
        items: [{ id: "schedule", occurrenceId: "session-1" }],
        nextCursor: "cursor-1",
      })
      .mockReturnValueOnce(next.promise);
    await mount(fetchPage, "", occurrenceKey);
    let pending!: Promise<void>;
    await act(async () => {
      pending = current.loadMore();
      void current.loadMore();
    });
    expect(fetchPage).toHaveBeenCalledTimes(2);
    expect(fetchPage.mock.calls[1]![0]).toBe("cursor-1");
    await act(async () => {
      next.resolve({
        items: [
          { id: "schedule", occurrenceId: "session-1" },
          { id: "schedule", occurrenceId: "session-2" },
        ],
        nextCursor: null,
      });
      await pending;
    });
    expect(current.items.map((row) => row.occurrenceId)).toEqual([
      "session-1",
      "session-2",
    ]);
    await act(async () => {
      await current.loadMore();
    });
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });
  it("aborts the old request on refresh and ignores its late response even when transport ignores abort", async () => {
    const old = deferred<CursorPage<Row>>();
    const fetchPage = vi
      .fn<FetchPage>()
      .mockReturnValueOnce(old.promise)
      .mockResolvedValueOnce({ items: [{ id: "fresh" }], nextCursor: null });
    await mount(fetchPage);
    await act(async () => {
      await current.refresh();
    });
    expect(fetchPage.mock.calls[0]![1].aborted).toBe(true);
    await act(async () => {
      old.resolve({ items: [{ id: "stale" }], nextCursor: "old-cursor" });
      await old.promise;
    });
    expect(current.items).toEqual([{ id: "fresh" }]);
    expect(current.nextCursor).toBeNull();
  });
  it("clears the previous page immediately while refreshing", async () => {
    const fresh = deferred<CursorPage<Row>>();
    const fetchPage = vi
      .fn<FetchPage>()
      .mockResolvedValueOnce({
        items: [{ id: "old" }],
        nextCursor: "old-cursor",
      })
      .mockReturnValueOnce(fresh.promise);
    await mount(fetchPage);
    let pending!: Promise<void>;
    await act(async () => {
      pending = current.refresh();
    });
    expect(current.items).toEqual([]);
    expect(current.nextCursor).toBeNull();
    expect(current.loading).toBe(true);
    await act(async () => {
      fresh.resolve({ items: [{ id: "new" }], nextCursor: null });
      await pending;
    });
    expect(current.items).toEqual([{ id: "new" }]);
  });
  it("hides old studio data and rejects the old studio response after a real tenant switch", async () => {
    const old = deferred<CursorPage<Row>>(),
      next = deferred<CursorPage<Row>>();
    const fetchPage = vi
      .fn<FetchPage>()
      .mockReturnValueOnce(old.promise)
      .mockReturnValueOnce(next.promise);
    await mount(fetchPage);
    await act(async () => {
      await tenantService.switchTenant("studio-b");
    });
    expect(current.items).toEqual([]);
    expect(fetchPage.mock.calls[0]![1].aborted).toBe(true);
    await act(async () => {
      old.resolve({ items: [{ id: "private-studio-a" }], nextCursor: null });
      await old.promise;
    });
    expect(current.items).toEqual([]);
    await act(async () => {
      next.resolve({ items: [{ id: "studio-b" }], nextCursor: null });
      await next.promise;
    });
    expect(current.items).toEqual([{ id: "studio-b" }]);
  });
  it("fences account changes even when the selected studio stays the same", async () => {
    const old = deferred<CursorPage<Row>>();
    const fetchPage = vi
      .fn<FetchPage>()
      .mockReturnValueOnce(old.promise)
      .mockResolvedValueOnce({
        items: [{ id: "account-b" }],
        nextCursor: null,
      });
    await mount(fetchPage);
    await act(async () => {
      authService.incrementGeneration();
      session("account-b");
    });
    await act(async () => {
      old.resolve({ items: [{ id: "account-a-secret" }], nextCursor: null });
      await old.promise;
    });
    expect(fetchPage.mock.calls[0]![1].aborted).toBe(true);
    expect(current.items).toEqual([{ id: "account-b" }]);
  });
  it("clears data and aborts requests when authentication ends", async () => {
    const waiting = deferred<CursorPage<Row>>();
    const fetchPage = vi
      .fn<FetchPage>()
      .mockResolvedValueOnce({ items: [{ id: "private" }], nextCursor: "next" })
      .mockReturnValueOnce(waiting.promise);
    await mount(fetchPage);
    let pending!: Promise<void>;
    await act(async () => {
      pending = current.loadMore();
    });
    await act(async () => {
      authService.incrementGeneration();
      authService.setSessionForTest(null);
    });
    expect(current.items).toEqual([]);
    expect(current.loading).toBe(false);
    expect(fetchPage.mock.calls[1]![1].aborted).toBe(true);
    await act(async () => {
      waiting.resolve({ items: [{ id: "late-private" }], nextCursor: null });
      await pending;
    });
    expect(current.items).toEqual([]);
  });
  it("aborts on unmount", async () => {
    const waiting = deferred<CursorPage<Row>>();
    const fetchPage = vi.fn<FetchPage>().mockReturnValue(waiting.promise);
    await mount(fetchPage);
    await act(async () => {
      tree!.unmount();
      tree = undefined;
    });
    expect(fetchPage.mock.calls[0]![1].aborted).toBe(true);
    await act(async () => {
      waiting.resolve({ items: [{ id: "late" }], nextCursor: null });
      await waiting.promise;
    });
  });
  it.each([401, 403])(
    "removes all previously loaded data on authorization failure %s",
    async (status) => {
      const fetchPage = vi
        .fn<FetchPage>()
        .mockResolvedValueOnce({
          items: [{ id: "private" }],
          nextCursor: "next",
        })
        .mockRejectedValueOnce(
          Object.assign(new Error("Access revoked"), { status }),
        );
      await mount(fetchPage);
      await act(async () => {
        await current.loadMore();
      });
      expect(current.items).toEqual([]);
      expect(current.nextCursor).toBeNull();
      expect(current.error).toBe("Access revoked");
    },
  );
  it("keeps the loaded page for a failed next-page request and retries the same cursor", async () => {
    const fetchPage = vi
      .fn<FetchPage>()
      .mockResolvedValueOnce({ items: [{ id: "first" }], nextCursor: "next" })
      .mockRejectedValueOnce(new Error("Connection lost"))
      .mockResolvedValueOnce({ items: [{ id: "second" }], nextCursor: null });
    await mount(fetchPage);
    await act(async () => {
      await current.loadMore();
    });
    expect(current.items).toEqual([{ id: "first" }]);
    expect(current.error).toBe("Connection lost");
    await act(async () => {
      await current.loadMore();
    });
    expect(fetchPage.mock.calls[2]![0]).toBe("next");
    expect(current.items.map((row) => row.id)).toEqual(["first", "second"]);
    expect(current.error).toBeNull();
  });
  it("rejects cursor loops without appending the looping page", async () => {
    const fetchPage = vi
      .fn<FetchPage>()
      .mockResolvedValueOnce({ items: [{ id: "first" }], nextCursor: "a" })
      .mockResolvedValueOnce({ items: [{ id: "second" }], nextCursor: "b" })
      .mockResolvedValueOnce({ items: [{ id: "loop" }], nextCursor: "a" });
    await mount(fetchPage);
    await act(async () => {
      await current.loadMore();
    });
    await act(async () => {
      await current.loadMore();
    });
    expect(current.items.map((row) => row.id)).toEqual(["first", "second"]);
    expect(current.error).toBe("Phản hồi phân trang không hợp lệ.");
  });
  it("does not request data before a server session is available", async () => {
    authService.setSessionForTest(null);
    const fetchPage = vi
      .fn<FetchPage>()
      .mockResolvedValue({ items: [{ id: "visible" }], nextCursor: null });
    await mount(fetchPage);
    expect(fetchPage).not.toHaveBeenCalled();
    await act(async () => {
      session();
    });
    expect(fetchPage).toHaveBeenCalledTimes(1);
    expect(current.items).toEqual([{ id: "visible" }]);
  });
  it("aborts old detail reads when the post identity changes", async () => {
    const waiting = deferred<CursorPage<Row>>();
    const fetchPage = vi
      .fn<FetchPage>()
      .mockReturnValueOnce(waiting.promise)
      .mockResolvedValueOnce({ items: [{ id: "post-b" }], nextCursor: null });
    await mount(fetchPage, "post-a");
    await act(async () => {
      tree!.update(createElement(Harness, { fetchPage, identity: "post-b" }));
    });
    expect(fetchPage.mock.calls[0]![1].aborted).toBe(true);
    await act(async () => {
      waiting.resolve({ items: [{ id: "post-a" }], nextCursor: null });
      await waiting.promise;
    });
    expect(current.items).toEqual([{ id: "post-b" }]);
  });
});
