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
  return {
    drain,
    track,
    afterPending<T>(run: () => Promise<T>) {
      const prior = [...pending];
      return track(
        Promise.resolve().then(async () => {
          await Promise.allSettled(prior);
          return run();
        }),
      );
    },
    it(name: string, run: () => void | Promise<void>) {
      register(name, () => track(Promise.resolve().then(run)));
    },
  };
}
