/**
 * Customer Account & Profile Screen for STUVIN Mobile App
 *
 * Implements STUVIN Account layout:
 * - Profile hero card with circle avatar, full name, email
 * - 3-column stats row: Visits, $ Credits, Class Credits
 * - Grouped lists: Account, Settings, Refer & Earn
 * - Full-width "Log out" button
 * - Preserves deletion request modal & all backend contracts
 */

import { useEffect, useRef, useState } from 'react'
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  useColorScheme,
  Pressable,
  Alert,
  Modal,
  TextInput,
  ActivityIndicator,
} from 'react-native'
import Constants from 'expo-constants'
import { ApiError, type NativeProfileSummary } from '@stuvin/api-client'
import { authService } from '../services/auth'
import { tenantService } from '../services/tenant'
import {
  deletionStatusLabels,
  hasActiveDeletionRequest,
  loadCustomerProfile,
  requestCustomerAccountDeletion,
} from '../services/profile'
import { colors } from '../theme/tokens'
import { StuvinIcon } from '../components/StuvinIcon'
import { type AppScreen, type RouteParams } from '../navigation/routes'
import { useLanguage } from '../i18n'

export interface CustomerProfileScreenProps {
  onNavigate?: (screen: AppScreen, params?: RouteParams) => void
  onLogout?: (() => void | Promise<void>) | undefined
  onSwitchTenant?: (() => void) | undefined
}

export function CustomerProfileScreen({
  onNavigate,
  onLogout,
  onSwitchTenant,
}: CustomerProfileScreenProps) {
  const isDarkMode = useColorScheme() === 'dark'
  const theme = isDarkMode ? colors.dark : colors.light
  const { language, setLanguage, t } = useLanguage()
  const user = authService.getCurrentUser()
  const activeTenant = tenantService.getActiveTenant()

  const [profile, setProfile] = useState<NativeProfileSummary | null>(null)
  const [loading, setLoading] = useState<boolean>(true)
  const [error, setError] = useState<string | null>(null)
  const [deleteOpen, setDeleteOpen] = useState<boolean>(false)
  const [password, setPassword] = useState<string>('')
  const [submitting, setSubmitting] = useState<boolean>(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)

  const mounted = useRef(false)
  const loadSequence = useRef(0)
  const deletionBusy = useRef(false)
  const stats = profile?.statistics
  const version = Constants.expoConfig?.version
  const context = () => `${authService.getActiveGeneration()}:${authService.getActiveTenantId() ?? ''}`

  async function load() {
    const sequence = ++loadSequence.current
    const bound = context()
    setLoading(true)
    setError(null)
    setProfile(null)
    try {
      const result = await loadCustomerProfile()
      if (mounted.current && sequence === loadSequence.current && bound === context()) {
        setProfile(result)
      }
    } catch {
      if (mounted.current && sequence === loadSequence.current && bound === context()) {
        setError('Không thể tải hồ sơ. Vui lòng thử lại.')
      }
    } finally {
      if (mounted.current && sequence === loadSequence.current && bound === context()) {
        setLoading(false)
      }
    }
  }

  useEffect(() => {
    mounted.current = true
    void load()
    return () => {
      mounted.current = false
      loadSequence.current++
    }
  }, [])

  function closeDeletion() {
    if (deletionBusy.current) return
    setDeleteOpen(false)
    setPassword('')
    setDeleteError(null)
  }

  async function submitDeletion() {
    if (deletionBusy.current || !password || !profile) return
    deletionBusy.current = true
    setSubmitting(true)
    setDeleteError(null)
    const bound = context()
    try {
      const receipt = await requestCustomerAccountDeletion(password)
      if (!mounted.current || bound !== context()) return
      setProfile((current) => (current ? { ...current, deletionRequest: receipt } : current))
      setDeleteOpen(false)
      setPassword('')
      Alert.alert(
        'Đã tiếp nhận yêu cầu',
        `Mã yêu cầu: ${receipt.id}\nTrạng thái: ${deletionStatusLabels[receipt.status]}`
      )
    } catch (failure) {
      if (mounted.current && bound === context()) {
        setPassword('')
        setDeleteError(
          failure instanceof ApiError && failure.rawCode === 'INVALID_PASSWORD'
            ? 'Mật khẩu không hợp lệ. Vui lòng nhập lại.'
            : failure instanceof ApiError && failure.status === 429
            ? 'Bạn đã thử quá nhiều lần. Vui lòng chờ một phút.'
            : 'Chưa xác nhận được yêu cầu. Bạn có thể tải lại hồ sơ để kiểm tra hoặc thử lại.'
        )
      }
    } finally {
      deletionBusy.current = false
      if (mounted.current && bound === context()) setSubmitting(false)
    }
  }

  const displayName = profile?.user.name ?? user?.name ?? 'Tài khoản'
  const displayEmail = profile?.user.email ?? user?.email ?? ''
  const nameInitials = displayName
    .split(' ')
    .map((w) => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase()

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.bgApp }]}
      contentContainerStyle={styles.content}
    >
      {loading ? <ActivityIndicator accessibilityLabel="Đang tải hồ sơ" color={theme.primary} style={{ marginVertical: 8 }} /> : null}
      {error ? (
        <Text accessibilityRole="alert" style={styles.errorText}>
          {error}
        </Text>
      ) : null}

      {/* STUVIN Account Header Card */}
      <View
        style={[
          styles.profileCard,
          {
            backgroundColor: theme.bgSurfaceElevated,
            borderColor: theme.borderDefault,
          },
        ]}
      >
        <View style={styles.profileHeaderRow}>
          <View style={[styles.avatarCircle, { backgroundColor: theme.primaryLight, borderColor: theme.primary }]}>
            <Text style={[styles.avatarText, { color: theme.primary }]}>
              {nameInitials || 'ST'}
            </Text>
          </View>

          <View style={{ flex: 1 }}>
            <Text style={[styles.fullName, { color: theme.textPrimary }]} numberOfLines={1}>
              {displayName}
            </Text>
            <Text style={[styles.emailText, { color: theme.textSecondary }]} numberOfLines={1}>
              {displayEmail}
            </Text>

            <Pressable
              onPress={() => (onSwitchTenant ? onSwitchTenant() : onNavigate?.('TenantSwitch'))}
              style={[styles.studioTag, { backgroundColor: theme.bgSurfaceMuted, flexDirection: 'row', alignItems: 'center', gap: 5 }]}
            >
              <StuvinIcon name="House" size={13} color={theme.textSecondary} />
              <Text style={[styles.studioTagText, { color: theme.textSecondary }]} numberOfLines={1}>
                {profile?.studio?.name ?? activeTenant?.name ?? 'STUVIN Studio'} ›
              </Text>
            </Pressable>
          </View>
        </View>

        {/* STUVIN 3-Item Stats Bar: Visits, $ Credits, Class Credits */}
        <View style={[styles.statsRow, { borderTopColor: theme.borderSubtle }]}>
          <View style={styles.statCol}>
            <Text style={[styles.statValue, { color: theme.textPrimary }]}>
              {stats?.visitsCount ?? 0}
            </Text>
            <Text style={[styles.statLabel, { color: theme.textSecondary }]}>Visits</Text>
          </View>

          <View style={[styles.statDivider, { backgroundColor: theme.borderDefault }]} />

          <View style={styles.statCol}>
            <Text style={[styles.statValue, { color: theme.textPrimary }]}>
              {stats?.loyaltyPoints ?? 0}
            </Text>
            <Text style={[styles.statLabel, { color: theme.textSecondary }]}>$ Credits</Text>
          </View>

          <View style={[styles.statDivider, { backgroundColor: theme.borderDefault }]} />

          <View style={styles.statCol}>
            <Text style={[styles.statValue, { color: theme.primary }]}>
              {stats?.unlimitedCredits ? '∞' : stats?.availableCredits ?? 0}
            </Text>
            <Text style={[styles.statLabel, { color: theme.textSecondary }]}>Class Credits</Text>
          </View>
        </View>
      </View>

      {/* Group 1: Account */}
      <View style={styles.groupSection}>
        <Text style={[styles.groupTitle, { color: theme.textSecondary }]}>Account</Text>

        <View style={[styles.menuContainer, { backgroundColor: theme.bgSurfaceElevated, borderColor: theme.borderDefault }]}>
          <Pressable
            onPress={() => onNavigate?.('Memberships')}
            style={[styles.menuItem, { borderBottomColor: theme.borderSubtle }]}
            accessibilityRole="button"
            accessibilityLabel="Gói tập của tôi"
          >
            <View style={styles.menuLeft}>
              <View style={styles.iconBox}>
                <StuvinIcon name="CreditCard" size={20} color={theme.primary} />
              </View>
              <Text style={[styles.menuLabel, { color: theme.textPrimary }]}>My memberships</Text>
            </View>
            <Text style={[styles.menuArrow, { color: theme.textMuted }]}>›</Text>
          </Pressable>

          <Pressable
            onPress={() => onNavigate?.('CustomerBookings')}
            style={[styles.menuItem, { borderBottomColor: theme.borderSubtle }]}
            accessibilityRole="button"
            accessibilityLabel="Lịch sử buổi tập"
          >
            <View style={styles.menuLeft}>
              <View style={styles.iconBox}>
                <StuvinIcon name="CalendarBlank" size={20} color={theme.primary} />
              </View>
              <Text style={[styles.menuLabel, { color: theme.textPrimary }]}>My bookings</Text>
            </View>
            <Text style={[styles.menuArrow, { color: theme.textMuted }]}>›</Text>
          </Pressable>

          <Pressable
            onPress={() => onNavigate?.('ProductsCatalog')}
            style={[styles.menuItem, { borderBottomWidth: 0 }]}
            accessibilityRole="button"
            accessibilityLabel="Phương thức thanh toán & đơn hàng"
          >
            <View style={styles.menuLeft}>
              <View style={styles.iconBox}>
                <StuvinIcon name="ShoppingBag" size={20} color={theme.primary} />
              </View>
              <Text style={[styles.menuLabel, { color: theme.textPrimary }]}>Purchases & Orders</Text>
            </View>
            <Text style={[styles.menuArrow, { color: theme.textMuted }]}>›</Text>
          </Pressable>
        </View>
      </View>

      {/* Group 2: Refer & Earn */}
      <View style={styles.groupSection}>
        <Text style={[styles.groupTitle, { color: theme.textSecondary }]}>Refer & Earn</Text>

        <View style={[styles.menuContainer, { backgroundColor: theme.bgSurfaceElevated, borderColor: theme.borderDefault }]}>
          <Pressable
            onPress={() => onNavigate?.('Referral')}
            style={[styles.menuItem, { borderBottomWidth: 0 }]}
            accessibilityRole="button"
            accessibilityLabel="Giới thiệu bạn bè"
          >
            <View style={styles.menuLeft}>
              <View style={styles.iconBox}>
                <StuvinIcon name="Gift" size={20} color={theme.primary} />
              </View>
              <Text style={[styles.menuLabel, { color: theme.textPrimary }]}>
                Friends you&apos;ve referred
              </Text>
            </View>
            <View style={styles.menuRightPill}>
              <View style={[styles.rewardBadge, { backgroundColor: theme.primaryLight }]}>
                <Text style={[styles.rewardBadgeText, { color: theme.primary }]}>+1 Buổi</Text>
              </View>
              <Text style={[styles.menuArrow, { color: theme.textMuted }]}>›</Text>
            </View>
          </Pressable>
        </View>
      </View>

      {/* Group 3: Settings */}
      <View style={styles.groupSection}>
        <Text style={[styles.groupTitle, { color: theme.textSecondary }]}>Settings</Text>

        <View style={[styles.menuContainer, { backgroundColor: theme.bgSurfaceElevated, borderColor: theme.borderDefault }]}>
          <Pressable
            onPress={() => onNavigate?.('NotificationsCenter')}
            style={[styles.menuItem, { borderBottomColor: theme.borderSubtle }]}
            accessibilityRole="button"
            accessibilityLabel="Cài đặt thông báo"
          >
            <View style={styles.menuLeft}>
              <View style={styles.iconBox}>
                <StuvinIcon name="Bell" size={20} color={theme.primary} />
              </View>
              <Text style={[styles.menuLabel, { color: theme.textPrimary }]}>Notifications</Text>
            </View>
            <Text style={[styles.menuArrow, { color: theme.textMuted }]}>›</Text>
          </Pressable>

          <Pressable
            onPress={() =>
              Alert.alert(
                'Hỗ Trợ Studio STUVIN',
                !profile
                  ? 'Chưa tải được thông tin liên hệ. Vui lòng tải lại hồ sơ.'
                  : [profile.contact?.phone, profile.contact?.email].filter(Boolean).join('\n') ||
                      'Studio STUVIN luôn sẵn sàng hỗ trợ bạn qua kênh chat hoặc hotline.'
              )
            }
            style={[styles.menuItem, { borderBottomColor: theme.borderSubtle }]}
            accessibilityRole="button"
            accessibilityLabel="Hỗ trợ"
          >
            <View style={styles.menuLeft}>
              <View style={styles.iconBox}>
                <StuvinIcon name="ChatCircleDots" size={20} color={theme.primary} />
              </View>
              <Text style={[styles.menuLabel, { color: theme.textPrimary }]}>Support</Text>
            </View>
            <Text style={[styles.menuArrow, { color: theme.textMuted }]}>›</Text>
          </Pressable>

          <Pressable
            onPress={() =>
              Alert.alert(
                'Thông Tin Ứng Dụng STUVIN',
                `STUVIN Mobile Customer App\nPhiên bản: ${version ?? '0.1.0'}\nNền tảng vận hành thể thao & làm đẹp thông minh.`,
                [{ text: 'Đóng', style: 'default' }]
              )
            }
            style={[styles.menuItem, { borderBottomColor: theme.borderSubtle }]}
            accessibilityRole="button"
            accessibilityLabel="Cài đặt ứng dụng"
          >
            <View style={styles.menuLeft}>
              <View style={styles.iconBox}>
                <StuvinIcon name="Gear" size={20} color={theme.primary} />
              </View>
              <Text style={[styles.menuLabel, { color: theme.textPrimary }]}>App settings</Text>
            </View>
            <Text style={[styles.menuVersion, { color: theme.textMuted }]}>{version ?? '0.1.0'}</Text>
          </Pressable>

          {/* Language Selector */}
          <Pressable
            onPress={() => {
              Alert.alert(
                t('selectLanguagePrompt'),
                '',
                [
                  { text: 'Tiếng Việt 🇻🇳', onPress: () => void setLanguage('vi') },
                  { text: 'English 🇬🇧', onPress: () => void setLanguage('en') },
                  { text: t('cancel'), style: 'cancel' },
                ]
              )
            }}
            style={[styles.menuItem, { borderBottomColor: theme.borderSubtle }]}
            accessibilityRole="button"
            accessibilityLabel={t('profileLanguage')}
          >
            <View style={styles.menuLeft}>
              <View style={styles.iconBox}>
                <StuvinIcon name="Tag" size={20} color={theme.primary} />
              </View>
              <Text style={[styles.menuLabel, { color: theme.textPrimary }]}>
                {t('profileLanguage')}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Text style={{ fontSize: 14, color: theme.primary, fontWeight: '600' }}>
                {language === 'vi' ? 'Tiếng Việt 🇻🇳' : 'English 🇬🇧'}
              </Text>
              <Text style={[styles.menuArrow, { color: theme.textMuted }]}>›</Text>
            </View>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            disabled={!profile || submitting || hasActiveDeletionRequest(profile.deletionRequest)}
            onPress={() => {
              setPassword('')
              setDeleteError(null)
              setDeleteOpen(true)
            }}
            style={[styles.menuItem, { borderBottomWidth: 0 }]}
          >
            <View style={styles.menuLeft}>
              <View style={styles.iconBox}>
                <StuvinIcon name="Trash" size={20} color="#ef4444" />
              </View>
              <Text style={[styles.menuLabel, { color: '#ef4444' }]}>Request account deletion</Text>
            </View>
            <Text style={[styles.menuArrow, { color: theme.textMuted }]}>›</Text>
          </Pressable>
        </View>
      </View>

      {/* Deletion Request Status Banner */}
      {profile?.deletionRequest ? (
        <View style={[styles.receiptCard, { backgroundColor: theme.bgSurfaceElevated, borderColor: theme.borderDefault }]}>
          <Text style={[styles.receiptTitle, { color: theme.textPrimary }]}>
            Yêu cầu xóa tài khoản: {deletionStatusLabels[profile.deletionRequest.status]}
          </Text>
          <Text selectable style={[styles.receiptMeta, { color: theme.textSecondary }]}>
            Mã yêu cầu: {profile.deletionRequest.id}
          </Text>
          <Text style={[styles.receiptMeta, { color: theme.textSecondary }]}>
            Cập nhật: {new Date(profile.deletionRequest.updatedAt).toLocaleString('vi-VN')}
          </Text>
        </View>
      ) : null}

      {/* Deletion Password Modal */}
      <Modal visible={deleteOpen} transparent animationType="fade" onRequestClose={closeDeletion}>
        <View style={styles.modalOverlay}>
          <View
            accessibilityViewIsModal
            style={[styles.modalContent, { backgroundColor: theme.bgSurfaceElevated }]}
          >
            <Text style={[styles.modalTitle, { color: theme.textPrimary }]}>
              Yêu cầu xóa tài khoản
            </Text>
            <Text style={[styles.modalDesc, { color: theme.textSecondary }]}>
              Nhập mật khẩu để gửi yêu cầu đến quản trị STUVIN. Việc gửi yêu cầu chưa xóa dữ liệu hay hủy gói tập ngay lập tức.
            </Text>
            <TextInput
              accessibilityLabel="Mật khẩu xác nhận yêu cầu xóa tài khoản"
              placeholder="Mật khẩu tài khoản"
              placeholderTextColor="#64748b"
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              textContentType="password"
              maxLength={256}
              editable={!submitting}
              value={password}
              onChangeText={setPassword}
              style={[styles.passwordInput, { color: theme.textPrimary, borderColor: theme.borderStrong }]}
            />
            {deleteError ? (
              <Text accessibilityRole="alert" style={styles.errorText}>
                {deleteError}
              </Text>
            ) : null}
            {submitting ? <ActivityIndicator accessibilityLabel="Đang gửi yêu cầu" color={theme.primary} /> : null}
            <Pressable
              accessibilityRole="button"
              disabled={submitting || !password}
              onPress={() => void submitDeletion()}
              style={[styles.deleteConfirmBtn, { opacity: !password || submitting ? 0.6 : 1 }]}
            >
              <Text style={styles.deleteConfirmBtnText}>Gửi yêu cầu xóa</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={submitting}
              onPress={closeDeletion}
              style={styles.cancelBtn}
            >
              <Text style={[styles.cancelBtnText, { color: theme.textSecondary }]}>Hủy</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* STUVIN Bottom Log Out Button */}
      <Pressable
        onPress={() => {
          Alert.alert('Xác nhận đăng xuất', 'Bạn có chắc chắn muốn đăng xuất khỏi STUVIN?', [
            { text: 'Hủy', style: 'cancel' },
            {
              text: 'Đăng Xuất',
              style: 'destructive',
              onPress: async () => {
                try {
                  await (onLogout ? onLogout() : authService.logout())
                } catch {
                  Alert.alert('Chưa thể hoàn tất đăng xuất', 'Vui lòng thử lại để xóa phiên đăng nhập.')
                }
              },
            },
          ])
        }}
        style={[
          styles.logoutBtn,
          {
            borderColor: theme.borderStrong,
            backgroundColor: theme.bgSurfaceElevated,
          },
        ]}
        accessibilityRole="button"
        accessibilityLabel="Đăng xuất"
      >
        <Text style={[styles.logoutBtnText, { color: '#ef4444' }]}>Log out</Text>
      </Pressable>

      <Text style={[styles.versionFooter, { color: theme.textMuted }]}>
        STUVIN {version ? `v${version}` : 'v0.1.0'}
      </Text>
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
  errorText: {
    color: '#ef4444',
    paddingVertical: 8,
    textAlign: 'center',
    fontSize: 13,
  },
  /* Profile Hero Card */
  profileCard: {
    padding: 18,
    borderRadius: 20,
    borderWidth: 1,
    marginBottom: 20,
  },
  profileHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  avatarCircle: {
    width: 60,
    height: 60,
    borderRadius: 30,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  avatarText: {
    fontSize: 22,
    fontWeight: '800',
  },
  fullName: {
    fontSize: 19,
    fontWeight: '800',
    marginBottom: 2,
  },
  emailText: {
    fontSize: 13,
    marginBottom: 6,
  },
  studioTag: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  studioTagText: {
    fontSize: 11,
    fontWeight: '600',
  },
  /* Stats Bar */
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    borderTopWidth: 1,
    paddingTop: 14,
  },
  statCol: {
    alignItems: 'center',
    flex: 1,
  },
  statValue: {
    fontSize: 18,
    fontWeight: '800',
    marginBottom: 2,
  },
  statLabel: {
    fontSize: 11,
    fontWeight: '500',
  },
  statDivider: {
    width: 1,
    height: 24,
  },
  /* Group Sections */
  groupSection: {
    marginBottom: 20,
  },
  groupTitle: {
    fontSize: 13,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 8,
    marginLeft: 4,
  },
  menuContainer: {
    borderRadius: 16,
    borderWidth: 1,
    overflow: 'hidden',
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
  },
  menuLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconBox: {
    width: 24,
    height: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuIcon: {
    fontSize: 18,
  },
  menuLabel: {
    fontSize: 15,
    fontWeight: '600',
  },
  menuArrow: {
    fontSize: 20,
    fontWeight: '600',
  },
  menuRightPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rewardBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  rewardBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  menuVersion: {
    fontSize: 13,
    fontWeight: '500',
  },
  /* Deletion Receipt */
  receiptCard: {
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 16,
  },
  receiptTitle: {
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 4,
  },
  receiptMeta: {
    fontSize: 12,
    marginTop: 2,
  },
  /* Modal */
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: 24,
  },
  modalContent: {
    padding: 22,
    borderRadius: 20,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 8,
  },
  modalDesc: {
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 16,
  },
  passwordInput: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    height: 48,
    fontSize: 15,
    marginBottom: 14,
  },
  deleteConfirmBtn: {
    backgroundColor: '#ef4444',
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
    marginBottom: 8,
  },
  deleteConfirmBtnText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  cancelBtn: {
    paddingVertical: 10,
    alignItems: 'center',
  },
  cancelBtnText: {
    fontSize: 14,
    fontWeight: '600',
  },
  /* Log out Button */
  logoutBtn: {
    paddingVertical: 14,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
    marginBottom: 16,
  },
  logoutBtnText: {
    fontSize: 15,
    fontWeight: '700',
  },
  versionFooter: {
    textAlign: 'center',
    fontSize: 12,
    marginBottom: 16,
  },
})
