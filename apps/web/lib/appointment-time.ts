function invalid(code: string, message: string): never {
  throw Object.assign(new Error(message), { code, statusCode: 422 })
}

function parsedTime(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})?$/i.exec(value)
  if (!match) return invalid('APPOINTMENT_TIME_INVALID', 'Thời gian đặt lịch không hợp lệ.')
  const [year, month, day, hour, minute, second, millisecond] = [Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4]), Number(match[5]), Number(match[6] ?? 0), Number((match[7] ?? '').padEnd(3, '0'))]
  const wall = new Date(Date.UTC(year!, month! - 1, day, hour, minute, second, millisecond))
  if (year! < 1000 || wall.getUTCFullYear() !== year || wall.getUTCMonth() !== month! - 1 || wall.getUTCDate() !== day
    || wall.getUTCHours() !== hour || wall.getUTCMinutes() !== minute || wall.getUTCSeconds() !== second) {
    return invalid('APPOINTMENT_TIME_INVALID', 'Ngày hoặc giờ đặt lịch không tồn tại.')
  }
  const instant = match[8] ? new Date(value) : null
  if (instant && !Number.isFinite(instant.getTime())) return invalid('APPOINTMENT_TIME_INVALID', 'Độ lệch múi giờ không hợp lệ.')
  return { wall, instant }
}

/** Intent is independent of the server/studio timezone; retries retain their original wall-time input. */
export function appointmentTimeIntent(value: string): string {
  const { wall, instant } = parsedTime(value)
  return instant ? instant.toISOString() : `local:${wall.toISOString().slice(0, -1)}`
}

function formatter(timezone: string) {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, numberingSystem: 'latn', hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
  } catch { return invalid('APPOINTMENT_TIMEZONE_INVALID', 'Múi giờ của studio không hợp lệ.') }
}
function parts(format: Intl.DateTimeFormat, date: Date) {
  const values = Object.fromEntries(format.formatToParts(date).map(part => [part.type, part.value]))
  return { date: `${values.year}-${values.month}-${values.day}`, time: `${values.hour}:${values.minute}`,
    epoch: Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day), Number(values.hour), Number(values.minute), Number(values.second)) }
}

/** Reject skipped/repeated DST wall times instead of silently booking a different instant. */
export function appointmentStartAt(value: string, timezone: string): Date {
  const { wall, instant } = parsedTime(value)
  if (instant) return instant
  const format = formatter(timezone), epoch = wall.getTime(), offsets = new Set<number>()
  for (const hours of [-36, -24, -12, 0, 12, 24, 36]) {
    const probe = epoch + hours * 3600000
    offsets.add(parts(format, new Date(probe)).epoch - Math.floor(probe / 1000) * 1000)
  }
  const wallSeconds = Math.floor(epoch / 1000) * 1000
  const candidates = [...offsets].map(offset => new Date(epoch - offset)).filter(date => parts(format, date).epoch === wallSeconds)
  if (candidates.length !== 1) return invalid(candidates.length ? 'APPOINTMENT_TIME_AMBIGUOUS' : 'APPOINTMENT_TIME_NONEXISTENT',
    'Giờ này bị trùng hoặc không tồn tại do chuyển múi giờ. Vui lòng chọn giờ khác hoặc gửi kèm độ lệch múi giờ.')
  return candidates[0]!
}

export function appointmentLocalTime(date: Date, timezone: string) {
  const local = parts(formatter(timezone), date)
  return { date: local.date, time: local.time }
}
