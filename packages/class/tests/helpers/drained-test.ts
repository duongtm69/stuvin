import { afterEach, it as register } from "vitest";

/** A timeout does not cancel Prisma work. Finish it before shared fixture teardown. */
export function drainedTest() {
  const pending = new Set<Promise<unknown>>();
  async function track<T>(operation: Promise<T>): Promise<T> {
    pending.add(operation);
    try {
      return await operation;
    } finally {
      pending.delete(operation);
    }
  }
  const drain = async () => {
    while (pending.size) await Promise.allSettled([...pending]);
  };
  afterEach(drain);
  return {
    drain,
    track,
    it(name: string, run: () => Promise<void>) {
      register(name, () => track(Promise.resolve().then(run)));
    },
  };
}
