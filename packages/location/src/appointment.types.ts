import type {
  AppointmentStatus,
  ResourceStatus,
  ResourceType,
  OfferingType,
} from '@stuvin/db'

export type {
  AppointmentStatus,
  ResourceStatus,
  ResourceType,
  OfferingType,
}

export interface TenantContext {
  organizationId: string
  userId: string
  sessionId?: string | undefined
  role?: string | undefined
  permissions?: string[] | undefined
}

export interface CreateResourceInput {
  locationId: string
  name: string
  roomId?: string | undefined
  code?: string | undefined
  type?: ResourceType | undefined
  status?: ResourceStatus | undefined
}

export interface UpdateResourceInput {
  name?: string | undefined
  roomId?: string | null | undefined
  code?: string | null | undefined
  type?: ResourceType | undefined
  status?: ResourceStatus | undefined
  expectedVersion: number
}

export interface RequestAppointmentInput {
  catalogQuoteId?: string | undefined
  catalogQuoteHash?: string | undefined
  offeringId: string
  instructorProfileId?: string | undefined
  teacherId?: string | undefined
  locationId: string
  roomId?: string | undefined
  resourceIds?: string[] | undefined
  customerId?: string | undefined
  customerProfileId?: string | undefined
  studentId?: string | undefined
  startAt: string | Date
  durationMinutes: number
  notes?: string | undefined
  idempotencyKey?: string | undefined
}

export interface HoldAppointmentInput {
  holdDurationMinutes?: number | undefined
  expectedVersion?: number | undefined
}

export interface ConfirmAppointmentInput {
  expectedVersion?: number | undefined
  customPriceAmount?: number | undefined
  roomId?: string | null | undefined
  instructorProfileId?: string | undefined
  teacherId?: string | undefined
}

export interface AvailableRoomOption {
  id: string
  name: string
  capacity: number
  locationId: string
  isAvailable: boolean
  conflictReason?: string | undefined
}

export interface ResolveRoomsForAppointmentResult {
  appointmentId: string
  locationId: string
  startAt: Date
  endAt: Date
  availableRooms: AvailableRoomOption[]
  suggestedRoomId: string | null
  conflictCount: number
}

export interface RescheduleAppointmentInput {
  startAt: string | Date
  durationMinutes?: number | undefined
  instructorProfileId?: string | undefined
  teacherId?: string | undefined
  roomId?: string | null | undefined
  resourceIds?: string[] | undefined
  expectedVersion: number
}

export interface CancelAppointmentInput {
  cancellationReason?: string | undefined
  expectedVersion?: number | undefined
}

export interface ListAppointmentsFilter {
  locationId?: string | undefined
  roomId?: string | undefined
  instructorProfileId?: string | undefined
  teacherId?: string | undefined
  studentId?: string | undefined
  customerId?: string | undefined
  customerProfileId?: string | undefined
  offeringId?: string | undefined
  status?: AppointmentStatus | AppointmentStatus[] | undefined
  startDate?: string | Date | undefined
  endDate?: string | Date | undefined
}

export type AppointmentFilter = ListAppointmentsFilter

export interface TimeSlot {
  startAt: Date
  endAt: Date
}
