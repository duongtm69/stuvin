import { afterEach, it as register } from "vitest";

/** Vitest timeouts do not cancel Prisma or fetch. Drain the entire case before fixtures are reused. */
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
    it(name: string, run: () => void | Promise<void>, timeout?: number) {
      const execute = (context: { signal: AbortSignal }) => afterPending(() => Promise.resolve().then(run), context.signal);
      if (timeout === undefined) register(name, execute);
      else register(name, execute, timeout);
    },
  };
}
