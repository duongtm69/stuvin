/** Resolve a studio wall-clock value without inheriting the device/browser timezone. */
export function studioLocalDateTimeToISO(
  value: string,
  timeZone: string,
): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})$/.exec(value);
  if (!match) throw new Error("Nhập ngày giờ theo dạng YYYY-MM-DD HH:mm.");
  const [year, month, day, hour, minute] = match.slice(1).map(Number) as [
    number,
    number,
    number,
    number,
    number,
  ];
  const wall = Date.UTC(year, month - 1, day, hour, minute);
  const check = new Date(wall);
  if (
    year < 1000 ||
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day ||
    check.getUTCHours() !== hour ||
    check.getUTCMinutes() !== minute
  )
    throw new Error("Ngày giờ không hợp lệ.");
  if (!timeZone) throw new Error("Studio chưa thiết lập múi giờ.");
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const wallAt = (instant: number) => {
    const parts = formatter.formatToParts(new Date(instant));
    const n = (name: string) =>
      Number(parts.find((part) => part.type === name)?.value);
    return Date.UTC(
      n("year"),
      n("month") - 1,
      n("day"),
      n("hour"),
      n("minute"),
      n("second"),
    );
  };
  const offsets = new Set(
    [-36, -24, -12, 0, 12, 24, 36].map((hours) => {
      const instant = wall + hours * 3600000;
      return wallAt(instant) - instant;
    }),
  );
  const candidates = [...offsets]
    .map((offset) => wall - offset)
    .filter((instant) => wallAt(instant) === wall);
  if (!candidates.length)
    throw new Error(
      "Thời điểm này không tồn tại trong múi giờ studio. Vui lòng chọn giờ khác.",
    );
  if (candidates.length !== 1)
    throw new Error(
      "Thời điểm này trùng hai lần do đổi giờ mùa. Vui lòng chọn giờ khác.",
    );
  return new Date(candidates[0]!).toISOString();
}
