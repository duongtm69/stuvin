import { describe, expect, it } from "vitest";
import { studioLocalDateTimeToISO } from "../src/studio-time";

describe("Studio wall-clock conversion independent of browser/device timezone", () => {
  it.each([
    ["2026-10-20 14:00", "Asia/Ho_Chi_Minh", "2026-10-20T07:00:00.000Z"],
    ["2026-10-20T14:00", "Australia/Sydney", "2026-10-20T03:00:00.000Z"],
    ["2026-07-20 14:00", "Australia/Sydney", "2026-07-20T04:00:00.000Z"],
    ["2026-10-20 00:00", "America/Los_Angeles", "2026-10-20T07:00:00.000Z"],
    ["2026-10-20 14:00", "Asia/Kathmandu", "2026-10-20T08:15:00.000Z"],
  ])("converts %s in %s", (local, zone, expected) =>
    expect(studioLocalDateTimeToISO(local, zone)).toBe(expected),
  );
  it.each([
    "2026-02-30 10:00",
    "2026-10-20 25:00",
    "2026-10-20 14:60",
    "invalid",
  ])("rejects invalid wall time %s", (local) =>
    expect(() => studioLocalDateTimeToISO(local, "UTC")).toThrow(),
  );
  it("rejects a missing hour at the spring DST boundary", () =>
    expect(() =>
      studioLocalDateTimeToISO("2026-03-08 02:30", "America/Los_Angeles"),
    ).toThrow(/không tồn tại/));
  it("rejects an ambiguous hour at the autumn DST boundary", () =>
    expect(() =>
      studioLocalDateTimeToISO("2026-11-01 01:30", "America/Los_Angeles"),
    ).toThrow(/trùng hai lần/));
  it("rejects an unknown or absent studio timezone", () => {
    expect(() =>
      studioLocalDateTimeToISO("2026-10-20 14:00", "Unknown/Studio"),
    ).toThrow();
    expect(() => studioLocalDateTimeToISO("2026-10-20 14:00", "")).toThrow();
  });
});
