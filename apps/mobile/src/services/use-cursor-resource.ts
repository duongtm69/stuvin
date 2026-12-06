import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { authService } from "./auth";

export interface CursorPage<T> {
  items: T[];
  nextCursor: string | null;
}
const defaultKey = (item: { id: string }) => item.id;
export const currentNativeScope = () =>
  `${authService.getCurrentUser()?.id ?? ""}:${authService.getActiveTenantId() ?? ""}:${authService.getActiveGeneration()}`;
export function useNativeScope() {
  return useSyncExternalStore(
    useCallback((changed: () => void) => authService.subscribe(changed), []),
    currentNativeScope,
  );
}

/** Cursor requests are fenced by identity/tenant generation and aborted on refresh/unmount. */
export function useCursorResource<T extends { id: string }>(
  fetchPage: (
    cursor: string | null,
    signal: AbortSignal,
  ) => Promise<CursorPage<T>>,
  identity = "",
  keyOf: (item: T) => string = defaultKey,
) {
  const scope = `${useNativeScope()}:${identity}`;
  const active = Boolean(
    authService.getCurrentUser() && authService.getActiveTenantId(),
  );
  const [state, setState] = useState<{
    scope: string;
    items: T[];
    nextCursor: string | null;
    loaded: boolean;
    loading: boolean;
    error: string | null;
  }>({
    scope,
    items: [],
    nextCursor: null,
    loaded: false,
    loading: false,
    error: null,
  });
  const stateRef = useRef(state),
    controller = useRef<AbortController | null>(null),
    sequence = useRef(0),
    seen = useRef(new Set<string>()),
    busy = useRef(false);
  stateRef.current = state;
  const load = useCallback(
    async (refresh: boolean) => {
      const previous = stateRef.current;
      if (
        !active ||
        (!refresh &&
          (busy.current ||
            previous.scope !== scope ||
            previous.loading ||
            !previous.loaded ||
            !previous.nextCursor))
      )
        return;
      controller.current?.abort();
      const current = new AbortController(),
        request = ++sequence.current;
      controller.current = current;
      busy.current = true;
      if (refresh) seen.current.clear();
      setState((before) => ({
        scope,
        items: refresh || before.scope !== scope ? [] : before.items,
        nextCursor: refresh ? null : before.nextCursor,
        loaded: refresh ? false : before.loaded,
        loading: true,
        error: null,
      }));
      try {
        const cursor = refresh ? null : previous.nextCursor;
        const page = await fetchPage(cursor, current.signal);
        if (request !== sequence.current || current.signal.aborted) return;
        if (
          !Array.isArray(page.items) ||
          page.items.some((item) => !item || typeof item.id !== "string") ||
          (page.nextCursor !== null &&
            (typeof page.nextCursor !== "string" ||
              !page.nextCursor ||
              page.nextCursor === cursor ||
              seen.current.has(page.nextCursor)))
        )
          throw new Error("Phản hồi phân trang không hợp lệ.");
        if (cursor) seen.current.add(cursor);
        setState((before) => {
          const entries = new Map(
            (refresh ? [] : before.items).map((item) => [keyOf(item), item]),
          );
          page.items.forEach((item) => entries.set(keyOf(item), item));
          return {
            scope,
            items: [...entries.values()],
            nextCursor: page.nextCursor,
            loaded: true,
            loading: false,
            error: null,
          };
        });
      } catch (error) {
        if (request !== sequence.current || current.signal.aborted) return;
        const status =
          error && typeof error === "object" && "status" in error
            ? error.status
            : null;
        setState((before) => ({
          ...before,
          items: status === 401 || status === 403 ? [] : before.items,
          nextCursor:
            status === 401 || status === 403 ? null : before.nextCursor,
          loading: false,
          error:
            error instanceof Error
              ? error.message
              : "Không thể tải dữ liệu. Vui lòng thử lại.",
        }));
      } finally {
        if (request === sequence.current) busy.current = false;
      }
    },
    [active, scope, fetchPage, keyOf],
  );
  useEffect(() => {
    if (active) void load(true);
    else
      setState({
        scope,
        items: [],
        nextCursor: null,
        loaded: false,
        loading: false,
        error: null,
      });
    return () => {
      sequence.current++;
      controller.current?.abort();
    };
  }, [active, scope, load]);
  const current =
    state.scope === scope
      ? state
      : {
          ...state,
          items: [] as T[],
          nextCursor: null,
          loading: active,
          error: null,
        };
  return {
    ...current,
    refresh: useCallback(() => load(true), [load]),
    loadMore: useCallback(() => load(false), [load]),
  };
}
