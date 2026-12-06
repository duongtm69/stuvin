import { afterEach, it as register } from "vitest";

/** Keep timed-out Prisma tasks from racing the next fixture cleanup. */
export function drainedTest() {
  const pending = new Set<Promise<unknown>>();
  const drain = async () => {
    while (pending.size) await Promise.allSettled([...pending]);
  };
  afterEach(drain);
  const track = async <T>(operation: Promise<T>): Promise<T> => {
    pending.add(operation);
    try {
      return await operation;
    } finally {
      pending.delete(operation);
    }
  };
  const afterPending = <T>(run: () => Promise<T>, signal?: AbortSignal) => {
    const prior = [...pending];
    return track(
      Promise.resolve().then(async () => {
        await Promise.allSettled(prior);
        signal?.throwIfAborted();
        return run();
      }),
    );
  };
  return {
    drain,
    track,
    afterPending,
    it(name: string, run: () => Promise<void>, timeout?: number) {
      // A hook timeout must not start another body while the old writes continue.
      // Vitest aborts this signal if a queued test expires before it can start.
      const execute = (context: { signal: AbortSignal }) => afterPending(run, context.signal);
      if (timeout === undefined) register(name, execute);
      else register(name, execute, timeout);
    },
  };
}

/** Observes actual operations without changing their arguments, result or concurrency. */
export function trackedAsyncService<T extends object>(
  service: T,
  track: <U>(operation: Promise<U>) => Promise<U>,
): T {
  return new Proxy(service, {
    get(target, property) {
      const value: unknown = Reflect.get(target, property, target);
      if (typeof value !== "function") return value;
      return (...args: unknown[]) => {
        const result: unknown = Reflect.apply(value, target, args);
        if (result && (typeof result === "object" || typeof result === "function")
          && typeof (result as { then?: unknown }).then === "function") {
          return track(Promise.resolve(result));
        }
        return result;
      };
    },
  });
}
