import { afterEach, it as register } from "vitest";

/** Test deadlines do not cancel Prisma tasks. Finish them before fixture teardown. */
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
      // A timed-out afterEach hook cannot let a later body race the old writes.
      const execute = (context: { signal: AbortSignal }) =>
        afterPending(() => Promise.resolve().then(run), context.signal);
      if (timeout === undefined) register(name, execute);
      else register(name, execute, timeout);
    },
  };
}
