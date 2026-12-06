/** Return only UTC instants that exactly match a studio wall time; never guess a DST fold or gap. */
export function studioDeadlineCandidates(
  local: string,
  timezone: string,
): string[] {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!match) return [];
  const target = match.slice(1).map(Number);
  const [year, month, day, hour, minute] = target as [
    number,
    number,
    number,
    number,
    number,
  ];
  if (
    year < 1 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59
  )
    return [];
  const epoch = (parts: number[]) => {
    const date = new Date(0);
    date.setUTCFullYear(parts[0]!, parts[1]! - 1, parts[2]!);
    date.setUTCHours(parts[3]!, parts[4]!, parts[5] ?? 0, 0);
    return date.getTime();
  };
  const naive = epoch(target),
    check = new Date(naive);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  )
    return [];
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const fields = ["year", "month", "day", "hour", "minute", "second"] as const;
  const parts = (instant: number) => {
    const values = new Map(
      formatter.formatToParts(instant).map((part) => [part.type, part.value]),
    );
    return fields.map((field) => Number(values.get(field)));
  };
  const offsets = new Set(
    [-36, -24, -12, 0, 12, 24, 36].map((hours) => {
      const probe = naive + hours * 3600_000;
      return epoch(parts(probe)) - probe;
    }),
  );
  return [
    ...new Set(
      [...offsets]
        .map((offset) => naive - offset)
        .filter((instant) =>
          parts(instant).every(
            (value, index) => value === (target[index] ?? 0),
          ),
        )
        .map((instant) => new Date(instant).toISOString()),
    ),
  ].sort();
}
