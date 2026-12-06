/**
 * Typed Navigation Routes for STUVIN Native Customer Mobile App
 *
 * Information Architecture:
 * - 4 Bottom Tabs: Home, Feed, Inbox, Account
 * - Nested Stack / Modal Flows: Discover, Classes, Bookings, Memberships, Payments, QR Check-In, Referral, Products, Gift Cards
 */

export type CustomerTabRoute = 'CustomerHome' | 'CustomerFeed' | 'CustomerInbox' | 'CustomerAccount'

export type AppScreen =
  | 'CustomerHome'
  | 'CustomerFeed'
  | 'CustomerInbox'
  | 'CustomerAccount'
  | 'DiscoverStudios'
  | 'StudioDetail'
  | 'ClassesSchedule'
  | 'ClassDetailModal'
  | 'AppointmentBookingModal'
  | 'AppointmentPayment'
  | 'CustomerBookings'
  | 'Memberships'
  | 'PaymentCheckout'
  | 'ConversationDetail'
  | 'CustomerPostDetail'
  | 'Referral'
  | 'ProductsCatalog'
  | 'GiftCards'
  | 'QrCheckInModal'
  | 'CustomerQrScanner'
  | 'NotificationsCenter'
  | 'StaffToday'
  | 'StaffClasses'
  | 'StaffSessionQr'
  | 'StaffInbox'
  | 'StaffCustomers'
  | 'StaffMore'
  | 'StartApp'
  | 'SignUp'
  | 'ForgotPassword'
  | 'Login'
  | 'TenantSwitch'
  | 'Unauthorized'
  | 'NotFound'

export interface RouteParams {
  postId?: string | undefined
  classId?: string | undefined
  classScheduleId?: string | undefined
  sessionId?: string | undefined
  appointmentId?: string | undefined
  viewerUserId?: string | undefined
  viewerSessionId?: string | undefined
  viewerGeneration?: number | undefined
  conversationId?: string | undefined
  organizationId?: string | undefined
  offeringId?: string | undefined
  entitlementId?: string | undefined
  amount?: number | undefined
  purpose?: string | undefined
  serviceName?: string | undefined
  returnScreen?: AppScreen | undefined
  tab?: 'main' | 'classes' | 'memberships' | 'products' | 'giftcards' | undefined
  classFilter?: 'PRIVATE_CLASS' | undefined
  step?: string | undefined
}

export interface NavigationTarget {
  screen: AppScreen
  params?: RouteParams | undefined
}
