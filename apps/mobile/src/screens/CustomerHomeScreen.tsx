/**
 * Customer Home Screen for STUVIN Mobile App
 *
 * Implements STUVIN-caliber Home screen layout:
 * - Top greeting & quick studio selector with notifications bell
 * - Top horizontal "Hosts" avatar row with "+ Khám phá" and studio host avatars
 * - Smart Notification permission / alert banner
 * - "Upcoming for you" section: Active class card OR clean STUVIN empty state card
 * - STUVIN VIP Pass & 1-touch signed QR check-in
 * - "Past bookings" section: STUVIN lavender ribbon banner with completed count + history
 * - Services & Utilities matrix
 * - Full-width bottom "Đặt lớp ngay →" action
 */

import { useEffect, useState } from 'react'
import {
  View,
  Text,
  Pressable,
  ScrollView,
  RefreshControl,
  ActivityIndicator,
  StyleSheet,
  useColorScheme,
} from 'react-native'
import { mobileApiClient } from '../services/api'
import { authService, type OrganizationMembership } from '../services/auth'
import { tenantService } from '../services/tenant'
import { calendarService } from '../services/calendar'
import { colors } from '../theme/tokens'
import { StuvinIcon } from '../components/StuvinIcon'
import { type AppScreen, type RouteParams } from '../navigation/routes'

export interface CustomerHomeScreenProps {
  onNavigate: (screen: AppScreen, params?: RouteParams) => void
}

interface UpcomingBooking {
  id: string
  className: string
  teacherName: string
  roomName: string
  startsAt: string
  endsAt: string
  status: string
  studioName?: string
}

interface HomeMembership {
  name: string
  status: string
  remainingCredits: number | null
  initialCredits: number | null
  endDate: string | null
  autoRenew: boolean
}

interface HomeBooking {
  id: string
  title: string
  teacherName?: string | null
  roomName?: string | null
  locationName?: string | null
  studioName?: string | null
  startAt: string
  endAt: string
  status: string
}

export function CustomerHomeScreen({ onNavigate }: CustomerHomeScreenProps) {
  const isDarkMode = useColorScheme() === 'dark'
  const theme = isDarkMode ? colors.dark : colors.light
  const user = authService.getCurrentUser()
  const activeTenant = tenantService.getActiveTenant()

  const [loading, setLoading] = useState<boolean>(true)
  const [refreshing, setRefreshing] = useState<boolean>(false)
  const [hosts, setHosts] = useState<OrganizationMembership[]>([])
  const [activeCredits, setActiveCredits] = useState<number | null>(null)
  const [totalCredits, setTotalCredits] = useState<number | null>(null)
  const [membershipName, setMembershipName] = useState<string | null>(null)
  const [membershipEndDate, setMembershipEndDate] = useState<string | null>(null)
  const [membershipAutoRenew, setMembershipAutoRenew] = useState<boolean>(false)
  const [upcomingBooking, setUpcomingBooking] = useState<UpcomingBooking | null>(null)
  const [pastBookings, setPastBookings] = useState<HomeBooking[]>([])
  const [showNotificationBanner, setShowNotificationBanner] = useState<boolean>(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  async function loadHomeData() {
    setLoadError(null)
    try {
      // 1. Available hosts
      const permitted = tenantService.getPermittedTenants()
      setHosts(permitted)

      // 2. Load memberships safely
      try {
        const memRes = await mobileApiClient.portal.memberships()
        const activeList = Array.isArray(memRes?.activeMemberships) ? (memRes.activeMemberships as HomeMembership[]) : []
        const topMem = activeList.find((item) => item.status === 'ACTIVE')
        setMembershipName(topMem?.name ?? null)
        setActiveCredits(topMem?.remainingCredits ?? null)
        setTotalCredits(topMem?.initialCredits ?? null)
        setMembershipEndDate(topMem?.endDate ?? null)
        setMembershipAutoRenew(topMem?.autoRenew === true)
      } catch {
        setMembershipName(null)
      }

      // 3. Load bookings safely (upcoming & past)
      try {
        const bookRes = await mobileApiClient.portal.bookings()
        const allBookings = Array.isArray(bookRes?.bookings) ? (bookRes.bookings as HomeBooking[]) : []

        const upcoming = allBookings
          .filter(
            (item) =>
              item.startAt &&
              new Date(item.startAt).getTime() > Date.now() &&
              !String(item.status).startsWith('CANCELLED')
          )
          .sort((a, b) => new Date(a.startAt).getTime() - new Date(b.startAt).getTime())

        const first = upcoming[0]
        setUpcomingBooking(
          first
            ? {
                id: first.id,
                className: first.title,
                teacherName: first.teacherName || 'Chưa phân công',
                roomName: first.roomName || first.locationName || 'Chưa xếp phòng',
                startsAt: first.startAt,
                endsAt: first.endAt,
                status: first.status,
                studioName: first.studioName || activeTenant?.name || 'Studio',
              }
            : null
        )

        const past = allBookings
          .filter(
            (item) =>
              (item.startAt && new Date(item.startAt).getTime() <= Date.now()) ||
              item.status === 'COMPLETED' ||
              item.status === 'ATTENDED'
          )
          .sort((a, b) => new Date(b.startAt).getTime() - new Date(a.startAt).getTime())
        setPastBookings(past)
      } catch {
        setUpcomingBooking(null)
        setPastBookings([])
      }
    } catch (err) {
      console.warn('loadHomeData error:', err)
      setLoadError('Không thể tải thông tin. Vui lòng kéo xuống để thử lại.')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }

  useEffect(() => {
    void loadHomeData()
  }, [])

  async function onRefresh() {
    setRefreshing(true)
    await loadHomeData()
  }

  async function handleSwitchHost(orgId: string) {
    if (orgId === activeTenant?.id) {
      onNavigate('StudioDetail', { organizationId: orgId })
      return
    }
    await tenantService.switchTenant(orgId)
    await loadHomeData()
  }

  function handleAddToCalendar() {
    if (!upcomingBooking) return
    void calendarService.openAddToCalendar({
      title: `${upcomingBooking.className} - STUVIN`,
      description: `Lớp tập cùng ${upcomingBooking.teacherName} tại ${upcomingBooking.roomName}`,
      location: `${upcomingBooking.roomName} - ${activeTenant?.name || 'Studio'}`,
      startDate: upcomingBooking.startsAt,
      endDate: upcomingBooking.endsAt,
    })
  }

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.bgApp }]}
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
    >
      {/* Top Header */}
      <View style={styles.topHeader}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.greetingText, { color: theme.textSecondary }]}>
            Xin chào, {user?.name || 'Học viên'}
          </Text>
          <Pressable
            onPress={() => onNavigate('TenantSwitch')}
            style={styles.studioSelector}
            accessibilityRole="button"
            accessibilityLabel="Đổi studio"
          >
            <Text style={[styles.studioName, { color: theme.textPrimary }]} numberOfLines={1}>
              {activeTenant?.name || 'STUVIN Studio'}
            </Text>
            <Text style={[styles.studioChevron, { color: theme.textSecondary }]}>▼</Text>
          </Pressable>
        </View>

        <Pressable
          onPress={() => onNavigate('NotificationsCenter')}
          style={[
            styles.bellBtn,
            {
              backgroundColor: theme.bgSurfaceElevated,
              borderColor: theme.borderDefault,
            },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Thông báo"
        >
          <StuvinIcon name="Bell" size={20} color={theme.textPrimary} />
        </Pressable>
      </View>

      {/* STUVIN Hosts Horizontal Scroll Bar */}
      <View style={styles.hostsSection}>
        <View style={styles.hostsHeaderRow}>
          <Text style={[styles.sectionHeading, { color: theme.textPrimary }]}>Hosts</Text>
          <Pressable onPress={() => onNavigate('DiscoverStudios')}>
            <Text style={[styles.seeAllText, { color: theme.primary }]}>Khám phá thêm ›</Text>
          </Pressable>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.hostsScrollList}
        >
          {/* Add / Explore Item */}
          <Pressable
            onPress={() => onNavigate('DiscoverStudios')}
            style={styles.hostItem}
            accessibilityRole="button"
            accessibilityLabel="Khám phá studio mới"
          >
            <View
              style={[
                styles.hostAvatarCircle,
                styles.hostAddCircle,
                {
                  borderColor: theme.borderStrong,
                  backgroundColor: theme.bgSurfaceMuted,
                },
              ]}
            >
              <Text style={[styles.hostAddPlus, { color: theme.primary }]}>+</Text>
            </View>
            <Text
              style={[styles.hostNameLabel, { color: theme.textSecondary }]}
              numberOfLines={1}
            >
              Khám phá
            </Text>
          </Pressable>

          {/* User's Host Studious */}
          {hosts.map((host) => {
            const isActive = host.id === activeTenant?.id
            const initials = host.name
              .split(' ')
              .map((w) => w[0])
              .filter(Boolean)
              .slice(0, 2)
              .join('')
              .toUpperCase()

            return (
              <Pressable
                key={host.id}
                onPress={() => void handleSwitchHost(host.id)}
                style={styles.hostItem}
                accessibilityRole="button"
                accessibilityLabel={host.name}
              >
                <View
                  style={[
                    styles.hostAvatarCircle,
                    {
                      borderColor: isActive ? theme.primary : theme.borderDefault,
                      borderWidth: isActive ? 2.5 : 1,
                      backgroundColor: isActive ? theme.primaryLight : theme.bgSurfaceElevated,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.hostInitials,
                      { color: isActive ? theme.primary : theme.textPrimary },
                    ]}
                  >
                    {initials || 'ST'}
                  </Text>
                  {isActive && <View style={[styles.activeDot, { backgroundColor: theme.primary }]} />}
                </View>
                <Text
                  style={[
                    styles.hostNameLabel,
                    {
                      color: isActive ? theme.primary : theme.textSecondary,
                      fontWeight: isActive ? '700' : '500',
                    },
                  ]}
                  numberOfLines={1}
                >
                  {host.name}
                </Text>
              </Pressable>
            )
          })}
        </ScrollView>
      </View>

      {/* STUVIN Notification Permission / Update Banner */}
      {showNotificationBanner && (
        <View
          style={[
            styles.notifBanner,
            {
              backgroundColor: isDarkMode ? 'rgba(79, 70, 229, 0.15)' : '#f5f3ff',
              borderColor: isDarkMode ? 'rgba(99, 102, 241, 0.3)' : '#ddd6fe',
            },
          ]}
        >
          <View style={styles.notifIconCircle}>
            <StuvinIcon name="Bell" size={18} color={theme.primary} />
          </View>
          <View style={{ flex: 1, paddingHorizontal: 10 }}>
            <Text style={[styles.notifText, { color: theme.textPrimary }]}>
              Không bỏ lỡ tin nhắn, thông báo lớp học và xác nhận đặt chỗ từ STUVIN
            </Text>
          </View>
          <Pressable
            onPress={() => onNavigate('NotificationsCenter')}
            style={[styles.notifEnableBtn, { backgroundColor: isDarkMode ? theme.primary : '#1e1b4b' }]}
            accessibilityRole="button"
            accessibilityLabel="Bật thông báo"
          >
            <Text style={styles.notifEnableText}>Bật ngay</Text>
          </Pressable>
          <Pressable
            onPress={() => setShowNotificationBanner(false)}
            style={styles.notifCloseBtn}
            accessibilityRole="button"
            accessibilityLabel="Đóng thông báo"
          >
            <StuvinIcon name="X" size={14} color={theme.textMuted} />
          </Pressable>
        </View>
      )}

      {loadError && <Text style={styles.errorText}>{loadError}</Text>}

      {/* STUVIN VIP Pass & QR Action */}
      {membershipName ? (
        <View
          style={[
            styles.membershipCard,
            {
              backgroundColor: isDarkMode ? '#1e1b4b' : '#312e81',
              borderColor: isDarkMode ? '#4338ca' : '#4338ca',
            },
          ]}
        >
          <View style={styles.memCardTop}>
            <View style={{ flex: 1 }}>
              <View style={styles.brandRow}>
                <View style={styles.stuvinDot} />
                <Text style={styles.memBadge}>HỘI VIÊN CHÍNH THỨC • STUVIN</Text>
              </View>
              <Text style={styles.memTitle} numberOfLines={1}>{membershipName}</Text>
            </View>

            <View style={styles.creditsPill}>
              <Text style={styles.creditsNum}>
                {totalCredits == null ? '∞' : activeCredits ?? 0}
              </Text>
              <Text style={styles.creditsLabel}>
                {totalCredits == null ? 'buổi' : `/ ${totalCredits} buổi`}
              </Text>
            </View>
          </View>

          <Text style={styles.memValidity}>
            {membershipEndDate
              ? `Hạn dùng: ${new Date(membershipEndDate).toLocaleDateString('vi-VN')}`
              : 'Không giới hạn thời hạn'}
            {' • '}
            {membershipAutoRenew ? 'Tự động gia hạn' : 'Không tự động gia hạn'}
          </Text>

          {/* 1-Touch QR Check-in Pass Button */}
          <Pressable
            onPress={() => onNavigate('QrCheckInModal')}
            style={({ pressed }) => [
              styles.qrPassBtn,
              { opacity: pressed ? 0.9 : 1 },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Mở thẻ check-in QR"
          >
            <StuvinIcon name="QrCode" size={18} color="#0f172a" />
            <Text style={styles.qrPassText}>Mở Thẻ Check-in QR Tức Thì</Text>
          </Pressable>
        </View>
      ) : !loading && !loadError ? (
        <Pressable
          onPress={() => onNavigate('Memberships')}
          style={[
            styles.membershipCard,
            styles.membershipEmptyCard,
            {
              backgroundColor: theme.bgSurfaceElevated,
              borderColor: theme.borderDefault,
            },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Đăng ký gói hội viên STUVIN"
        >
          <View style={styles.memEmptyContent}>
            <View style={{ marginRight: 12 }}>
              <StuvinIcon name="CreditCard" size={24} color={theme.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.memEmptyTitle, { color: theme.textPrimary }]}>
                Đăng ký gói hội viên STUVIN
              </Text>
              <Text style={[styles.memEmptySub, { color: theme.textSecondary }]}>
                Nhận ưu đãi buổi tập không giới hạn & quyền lợi VIP
              </Text>
            </View>
            <Text style={[styles.memEmptyArrow, { color: theme.primary }]}>→</Text>
          </View>
        </Pressable>
      ) : null}

      {loading && !refreshing && (
        <ActivityIndicator size="small" color={theme.primary} style={{ marginVertical: 12 }} />
      )}

      {/* STUVIN Section: "Upcoming for you" */}
      <View style={styles.sectionHeaderRow}>
        <Text style={[styles.sectionHeading, { color: theme.textPrimary }]}>
          Upcoming for you
        </Text>
        {upcomingBooking && (
          <Pressable onPress={() => onNavigate('CustomerBookings')}>
            <Text style={[styles.seeAllText, { color: theme.primary }]}>Xem tất cả ›</Text>
          </Pressable>
        )}
      </View>

      {upcomingBooking ? (
        <View
          style={[
            styles.upcomingCard,
            {
              backgroundColor: theme.bgSurfaceElevated,
              borderColor: theme.borderDefault,
            },
          ]}
        >
          <View style={styles.upcomingHeader}>
            <View style={styles.upcomingStudioBadge}>
              <View style={[styles.badgeDot, { backgroundColor: theme.primary }]} />
              <Text style={[styles.upcomingStudioText, { color: theme.primary }]}>
                {upcomingBooking.studioName || activeTenant?.name || 'Studio'}
              </Text>
            </View>
            <View style={styles.confirmedPill}>
              <Text style={styles.confirmedText}>✓ Đã Giữ Chỗ</Text>
            </View>
          </View>

          <Text style={[styles.upcomingClassName, { color: theme.textPrimary }]}>
            {upcomingBooking.className}
          </Text>

          <Text style={[styles.upcomingMeta, { color: theme.textSecondary }]}>
            Huấn luyện viên: {upcomingBooking.teacherName} • {upcomingBooking.roomName}
          </Text>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginVertical: 4 }}>
            <StuvinIcon name="Clock" size={14} color={theme.primary} />
            <Text style={[styles.upcomingTime, { color: theme.textPrimary, marginVertical: 0 }]}>
              {new Date(upcomingBooking.startsAt).toLocaleTimeString('vi-VN', {
                hour: '2-digit',
                minute: '2-digit',
              })}{' '}
              -{' '}
              {new Date(upcomingBooking.endsAt).toLocaleTimeString('vi-VN', {
                hour: '2-digit',
                minute: '2-digit',
              })}
              ,{' '}
              {new Date(upcomingBooking.startsAt).toLocaleDateString('vi-VN', {
                weekday: 'short',
                day: '2-digit',
                month: '2-digit',
              })}
            </Text>
          </View>

          <View style={styles.upcomingActions}>
            <Pressable
              onPress={handleAddToCalendar}
              style={[
                styles.calBtn,
                { borderColor: theme.borderStrong, backgroundColor: theme.bgSurfaceMuted, flexDirection: 'row', alignItems: 'center', gap: 6 },
              ]}
              accessibilityRole="button"
              accessibilityLabel="Thêm vào lịch điện thoại"
            >
              <StuvinIcon name="CalendarBlank" size={14} color={theme.textSecondary} />
              <Text style={[styles.calBtnText, { color: theme.textSecondary }]}>
                Thêm vào lịch
              </Text>
            </Pressable>

            <Pressable
              onPress={() => onNavigate('CustomerBookings')}
              style={[styles.detailBtn, { backgroundColor: theme.primary }]}
              accessibilityRole="button"
              accessibilityLabel="Xem chi tiết lịch học"
            >
              <Text style={styles.detailBtnText}>Chi tiết ❯</Text>
            </Pressable>
          </View>
        </View>
      ) : (
        /* Exact STUVIN Empty State Card */
        <View
          style={[
            styles.emptyBookingCard,
            {
              backgroundColor: theme.bgSurfaceElevated,
              borderColor: theme.borderDefault,
            },
          ]}
        >
          <View style={[styles.emptyIconCircle, { backgroundColor: theme.primaryLight }]}>
            <StuvinIcon name="CalendarBlank" size={28} color={theme.primary} />
          </View>
          <Text style={[styles.emptyBookingTitle, { color: theme.textPrimary }]}>
            Chưa có buổi học nào sắp tới
          </Text>
          <Text style={[styles.emptyBookingSub, { color: theme.textSecondary }]}>
            Tìm kiếm lớp học, lịch hẹn hoặc sự kiện tiếp theo của bạn
          </Text>
          <Pressable
            onPress={() => onNavigate('ClassesSchedule')}
            style={[styles.emptyBookNowBtn, { backgroundColor: isDarkMode ? theme.primary : '#0f172a' }]}
            accessibilityRole="button"
            accessibilityLabel="Đặt lớp ngay"
          >
            <Text style={styles.emptyBookNowText}>Đặt lớp ngay →</Text>
          </Pressable>
        </View>
      )}

      {/* STUVIN Section: "Past bookings" */}
      <View style={styles.pastSectionContainer}>
        {/* STUVIN Lavender Ribbon Banner */}
        <View
          style={[
            styles.pastRibbonBanner,
            {
              backgroundColor: isDarkMode ? 'rgba(79, 70, 229, 0.2)' : '#ede9fe',
              borderColor: isDarkMode ? 'rgba(99, 102, 241, 0.3)' : '#ddd6fe',
            },
          ]}
        >
          <Text style={[styles.pastRibbonText, { color: isDarkMode ? '#e0e7ff' : '#4338ca' }]}>
            Buổi tập đã hoàn thành
          </Text>
          <View style={[styles.pastCountChip, { backgroundColor: isDarkMode ? '#4f46e5' : '#4338ca' }]}>
            <Text style={styles.pastCountText}>{pastBookings.length}</Text>
          </View>
        </View>

        {pastBookings.length > 0 ? (
          <View style={styles.pastBookingsList}>
            {pastBookings.slice(0, 3).map((item) => (
              <View
                key={item.id}
                style={[
                  styles.pastItemCard,
                  {
                    backgroundColor: theme.bgSurfaceElevated,
                    borderColor: theme.borderDefault,
                  },
                ]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[styles.pastItemTitle, { color: theme.textPrimary }]}>
                    {item.title}
                  </Text>
                  <Text style={[styles.pastItemMeta, { color: theme.textSecondary }]}>
                    {item.teacherName || 'Huấn luyện viên'} •{' '}
                    {new Date(item.startAt).toLocaleDateString('vi-VN')}
                  </Text>
                </View>
                <Pressable
                  onPress={() => onNavigate('ClassesSchedule')}
                  style={[styles.rebookBtn, { borderColor: theme.borderStrong }]}
                >
                  <Text style={[styles.rebookText, { color: theme.primary }]}>Đặt lại</Text>
                </Pressable>
              </View>
            ))}
          </View>
        ) : (
          <View
            style={[
              styles.emptyBookingCard,
              {
                backgroundColor: theme.bgSurfaceElevated,
                borderColor: theme.borderDefault,
                marginTop: 10,
              },
            ]}
          >
            <View style={{ marginBottom: 8 }}>
              <StuvinIcon name="Barbell" size={28} color={theme.textSecondary} />
            </View>
            <Text style={[styles.emptyBookingTitle, { fontSize: 15, color: theme.textPrimary }]}>
              Chưa có buổi tập nào đã hoàn thành
            </Text>
            <Text style={[styles.emptyBookingSub, { color: theme.textSecondary }]}>
              Lịch sử tham gia các lớp tại studio sẽ hiển thị ở đây
            </Text>
          </View>
        )}
      </View>

      {/* Services & Utilities Grid */}
      <Text style={[styles.sectionHeading, { color: theme.textPrimary, marginTop: 12 }]}>
        Dịch Vụ & Tiện Ích
      </Text>

      <View style={styles.actionsGrid}>
        <Pressable
          onPress={() => onNavigate('ClassesSchedule')}
          style={[
            styles.actionCard,
            {
              backgroundColor: theme.bgSurfaceElevated,
              borderColor: theme.borderDefault,
            },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Lịch lớp học"
        >
          <View style={{ marginBottom: 8 }}>
            <StuvinIcon name="CalendarBlank" size={26} color={theme.primary} />
          </View>
          <Text style={[styles.actionTitle, { color: theme.textPrimary }]}>
            Đặt Lớp Ngay
          </Text>
          <Text style={[styles.actionSub, { color: theme.textSecondary }]}>
            Thời khóa biểu lớp
          </Text>
        </Pressable>

        <Pressable
          onPress={() => onNavigate('ClassesSchedule', { classFilter: 'PRIVATE_CLASS' })}
          style={[
            styles.actionCard,
            {
              backgroundColor: theme.bgSurfaceElevated,
              borderColor: theme.borderDefault,
            },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Lớp riêng tư"
        >
          <View style={{ marginBottom: 8 }}>
            <StuvinIcon name="Barbell" size={26} color={theme.primary} />
          </View>
          <Text style={[styles.actionTitle, { color: theme.textPrimary }]}>
            Lớp Riêng Tư
          </Text>
          <Text style={[styles.actionSub, { color: theme.textSecondary }]}>
            1 kèm 1 cùng HLV
          </Text>
        </Pressable>

        <Pressable
          onPress={() => onNavigate('Memberships')}
          style={[
            styles.actionCard,
            {
              backgroundColor: theme.bgSurfaceElevated,
              borderColor: theme.borderDefault,
            },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Gói tập và thẻ"
        >
          <View style={{ marginBottom: 8 }}>
            <StuvinIcon name="CreditCard" size={26} color={theme.primary} />
          </View>
          <Text style={[styles.actionTitle, { color: theme.textPrimary }]}>
            Gói Tập & Thẻ
          </Text>
          <Text style={[styles.actionSub, { color: theme.textSecondary }]}>
            Mua thêm & gia hạn
          </Text>
        </Pressable>

        <Pressable
          onPress={() => onNavigate('Referral')}
          style={[
            styles.actionCard,
            {
              backgroundColor: theme.bgSurfaceElevated,
              borderColor: theme.borderDefault,
            },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Mời bạn bè"
        >
          <View style={{ marginBottom: 8 }}>
            <StuvinIcon name="Gift" size={26} color={theme.primary} />
          </View>
          <Text style={[styles.actionTitle, { color: theme.textPrimary }]}>
            Mời Bạn Bè
          </Text>
          <Text style={[styles.actionSub, { color: theme.textSecondary }]}>
            Nhận 1 buổi miễn phí
          </Text>
        </Pressable>

        <Pressable
          onPress={() => onNavigate('DiscoverStudios')}
          style={[
            styles.actionCard,
            {
              backgroundColor: theme.bgSurfaceElevated,
              borderColor: theme.borderDefault,
            },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Tìm studio gần bạn"
        >
          <View style={{ marginBottom: 8 }}>
            <StuvinIcon name="MapPin" size={26} color={theme.primary} />
          </View>
          <Text style={[styles.actionTitle, { color: theme.textPrimary }]}>
            Tìm Studio
          </Text>
          <Text style={[styles.actionSub, { color: theme.textSecondary }]}>
            Gần bạn nhất
          </Text>
        </Pressable>

        <Pressable
          onPress={() => onNavigate('ProductsCatalog')}
          style={[
            styles.actionCard,
            {
              backgroundColor: theme.bgSurfaceElevated,
              borderColor: theme.borderDefault,
            },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Cửa hàng phụ kiện"
        >
          <View style={{ marginBottom: 8 }}>
            <StuvinIcon name="ShoppingBag" size={26} color={theme.primary} />
          </View>
          <Text style={[styles.actionTitle, { color: theme.textPrimary }]}>
            Phụ Kiện Tập
          </Text>
          <Text style={[styles.actionSub, { color: theme.textSecondary }]}>
            Vớ bám sàn, thảm
          </Text>
        </Pressable>
      </View>

      {/* STUVIN Bottom Full-width Action Button */}
      <View style={styles.bottomBookBar}>
        <Pressable
          onPress={() => onNavigate('ClassesSchedule')}
          style={[
            styles.bottomBookBtn,
            { backgroundColor: isDarkMode ? theme.primary : '#0f172a' },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Đặt lớp ngay bây giờ"
        >
          <Text style={styles.bottomBookBtnText}>Book now →</Text>
        </Pressable>
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    padding: 16,
    paddingBottom: 48,
  },
  topHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  greetingText: {
    fontSize: 13,
    fontWeight: '500',
  },
  studioSelector: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
  },
  studioName: {
    fontSize: 20,
    fontWeight: '800',
    marginRight: 6,
    letterSpacing: -0.3,
  },
  studioChevron: {
    fontSize: 11,
    marginTop: 2,
  },
  bellBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  /* Hosts Strip */
  hostsSection: {
    marginBottom: 16,
  },
  hostsHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  sectionHeading: {
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  seeAllText: {
    fontSize: 13,
    fontWeight: '600',
  },
  hostsScrollList: {
    paddingVertical: 4,
    gap: 14,
  },
  hostItem: {
    alignItems: 'center',
    width: 68,
  },
  hostAvatarCircle: {
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    marginBottom: 6,
  },
  hostAddCircle: {
    borderStyle: 'dashed',
    borderWidth: 1.5,
  },
  hostAddPlus: {
    fontSize: 24,
    fontWeight: '600',
  },
  hostInitials: {
    fontSize: 16,
    fontWeight: '700',
  },
  activeDot: {
    position: 'absolute',
    bottom: -2,
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  hostNameLabel: {
    fontSize: 11,
    textAlign: 'center',
  },
  /* Notification Banner */
  notifBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 16,
  },
  notifIconCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  notifText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
  },
  notifEnableBtn: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 20,
  },
  notifEnableText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  notifCloseBtn: {
    padding: 6,
    marginLeft: 4,
  },
  notifCloseText: {
    fontSize: 14,
    fontWeight: '600',
  },
  errorText: {
    color: '#ef4444',
    paddingVertical: 8,
    textAlign: 'center',
    fontSize: 13,
  },
  /* Membership Card */
  membershipCard: {
    padding: 18,
    borderRadius: 18,
    borderWidth: 1,
    marginBottom: 20,
    shadowColor: '#4f46e5',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 10,
    elevation: 3,
  },
  brandRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  stuvinDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#38bdf8',
    marginRight: 6,
  },
  memBadge: {
    color: '#c7d2fe',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
  },
  memCardTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  memTitle: {
    fontSize: 19,
    fontWeight: '800',
    color: '#ffffff',
    marginTop: 2,
  },
  creditsPill: {
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    alignItems: 'center',
  },
  creditsNum: {
    color: '#ffffff',
    fontSize: 18,
    fontWeight: '800',
  },
  creditsLabel: {
    color: '#e0e7ff',
    fontSize: 10,
    fontWeight: '600',
  },
  memValidity: {
    color: '#c7d2fe',
    fontSize: 12,
    marginTop: 10,
    marginBottom: 14,
  },
  qrPassBtn: {
    backgroundColor: '#ffffff',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 12,
    gap: 6,
  },
  qrPassIcon: {
    fontSize: 16,
  },
  qrPassText: {
    color: '#312e81',
    fontSize: 14,
    fontWeight: '700',
  },
  membershipEmptyCard: {
    padding: 16,
    shadowColor: '#000000',
    shadowOpacity: 0.04,
  },
  memEmptyContent: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  memEmptyTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  memEmptySub: {
    fontSize: 12,
    marginTop: 2,
  },
  memEmptyArrow: {
    fontSize: 18,
    fontWeight: '700',
    marginLeft: 8,
  },
  /* Upcoming Section */
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  upcomingCard: {
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 20,
  },
  upcomingHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  upcomingStudioBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  badgeDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  upcomingStudioText: {
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
  },
  confirmedPill: {
    backgroundColor: '#ecfdf5',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  confirmedText: {
    color: '#059669',
    fontSize: 11,
    fontWeight: '700',
  },
  upcomingClassName: {
    fontSize: 17,
    fontWeight: '800',
    marginBottom: 4,
  },
  upcomingMeta: {
    fontSize: 13,
    marginBottom: 6,
  },
  upcomingTime: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 12,
  },
  upcomingActions: {
    flexDirection: 'row',
    gap: 10,
  },
  calBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
  },
  calBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  detailBtn: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  /* STUVIN Empty Card */
  emptyBookingCard: {
    padding: 24,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  emptyIconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  emptyBookingTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 6,
    textAlign: 'center',
  },
  emptyBookingSub: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 18,
    paddingHorizontal: 16,
    marginBottom: 16,
  },
  emptyBookNowBtn: {
    paddingHorizontal: 22,
    paddingVertical: 11,
    borderRadius: 24,
  },
  emptyBookNowText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  /* STUVIN Past Section */
  pastSectionContainer: {
    marginBottom: 20,
  },
  pastRibbonBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  pastRibbonText: {
    fontSize: 14,
    fontWeight: '700',
  },
  pastCountChip: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 12,
  },
  pastCountText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  pastBookingsList: {
    marginTop: 10,
    gap: 8,
  },
  pastItemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  pastItemTitle: {
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 3,
  },
  pastItemMeta: {
    fontSize: 12,
  },
  rebookBtn: {
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 10,
  },
  rebookText: {
    fontSize: 12,
    fontWeight: '700',
  },
  /* Action Grid */
  actionsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
    marginTop: 12,
    marginBottom: 24,
  },
  actionCard: {
    width: '48%',
    flexGrow: 1,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
  },
  actionEmoji: {
    fontSize: 22,
    marginBottom: 6,
  },
  actionTitle: {
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 2,
  },
  actionSub: {
    fontSize: 12,
  },
  /* Bottom Full-width Book Button */
  bottomBookBar: {
    marginTop: 8,
  },
  bottomBookBtn: {
    width: '100%',
    paddingVertical: 14,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomBookBtnText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '700',
  },
})
