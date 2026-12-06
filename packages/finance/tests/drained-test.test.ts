import { describe, expect, it } from "vitest";
import { drainedTest } from "./helpers/drained-test.ts";

const deferred = () => {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { promise, release };
};

describe("Fixture cleanup admission after an observer stops awaiting a hook", () => {
  const { track, afterPending } = drainedTest();

  it("keeps a reset behind the complete prior case even when the hook was admitted earlier", async () => {
    const previous = deferred(),
      events: string[] = [];
    const oldCase = track(
      previous.promise.then(() => {
        events.push("case-finished");
      }),
    );
    const reset = afterPending(async () => {
      events.push("reset-started");
    });
    try {
      await Promise.resolve();
      expect(events).toEqual([]);
    } finally {
      previous.release();
      await Promise.allSettled([oldCase, reset]);
    }
    expect(events).toEqual(["case-finished", "reset-started"]);
  });

  it("keeps the queued hook visible to the next reset when its original caller no longer waits", async () => {
    const previous = deferred(),
      firstReset = deferred(),
      events: string[] = [];
    const oldCase = track(previous.promise);
    const first = afterPending(async () => {
      events.push("first-started");
      await firstReset.promise;
      events.push("first-finished");
    });
    const second = afterPending(async () => {
      events.push("second-started");
    });
    try {
      previous.release();
      await oldCase;
      await Promise.resolve();
      expect(events).not.toContain("second-started");
    } finally {
      previous.release();
      firstReset.release();
      await Promise.allSettled([oldCase, first, second]);
    }
    expect(events).toEqual([
      "first-started",
      "first-finished",
      "second-started",
    ]);
  });
});
