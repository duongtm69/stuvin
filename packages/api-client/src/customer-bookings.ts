export interface CustomerBooking {
  id: string;
  type: "CLASS" | "APPOINTMENT";
  title: string;
  description: string | null;
  status: string;
  displayStatus: string;
  startAt: string;
  endAt: string;
  timezone: string;
  currency: string | null;
  organizationId: string;
  studioName: string;
  studioLogo: string | null;
  isUpcoming: boolean;
  canCancel: boolean;
  holdExpiresAt: string | null;
  durationMinutes: number;
  priceAmount: string | null;
  teacherName: string | null;
  teacherAvatar: string | null;
  roomName: string | null;
  locationName: string | null;
  locationAddress: string | null;
  locationProvidedAfterBooking: boolean;
  classScheduleId?: string | null;
  classSessionId?: string | null;
  classStatus?: string | null;
  classSessionStatus?: string | null;
  maxCapacity?: number | null;
  waitlistPosition?: number | null;
  notes?: string | null;
  cancellationReason?: string | null;
  cancelledAt?: string | null;
  confirmedAt?: string | null;
  teacherId?: string | null;
  teacherSpecialties?: string[];
  locationId?: string | null;
  roomId?: string | null;
}
export interface CustomerBookingsPage {
  success: true;
  bookings: CustomerBooking[];
  nextCursor: string | null;
  hasMore: boolean;
}

export function customerBookingStatusLabel(
  status: string,
  locale = "vi",
): string {
  const labels: Record<string, [string, string]> = {
    REQUESTED: ["Chờ studio xác nhận", "Awaiting studio confirmation"],
    HELD: ["Đang giữ lịch tạm thời", "Temporarily held"],
    CONFIRMED: ["Đã xác nhận", "Confirmed"],
    BOOKED: ["Đã đặt chỗ", "Booked"],
    ACTIVE: ["Đang tham gia", "Active"],
    WAITLISTED: ["Đang chờ chỗ", "Waitlisted"],
    ATTENDED: ["Đã tham gia", "Attended"],
    COMPLETED: ["Đã hoàn thành", "Completed"],
    NO_SHOW: ["Vắng mặt", "No-show"],
    EXPIRED: ["Hết hạn giữ lịch", "Hold expired"],
    DECLINED: ["Studio từ chối", "Declined"],
    CANCELLED: ["Đã hủy", "Cancelled"],
    CANCELLED_EARLY: ["Đã hủy sớm", "Cancelled early"],
    CANCELLED_LATE: ["Đã hủy muộn", "Cancelled late"],
    CANCELLED_BY_STUDIO: ["Studio đã hủy", "Cancelled by studio"],
  };
  return (
    labels[status]?.[locale.startsWith("en") ? 1 : 0] ??
    (locale.startsWith("en")
      ? "Status unavailable"
      : "Chưa có thông tin trạng thái")
  );
}
