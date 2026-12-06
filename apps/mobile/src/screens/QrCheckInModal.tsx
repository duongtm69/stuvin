/**
 * Instant Member Check-In QR Pass Modal for STUVIN Mobile App
 *
 * Displays a short-lived cryptographically signed QR token with countdown timer.
 * Automatically refreshes token 10s before expiration.
 */

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import {
  View, ScrollView, AppState, BackHandler, useWindowDimensions,
  Text,
  Pressable,
  ActivityIndicator,
  StyleSheet,
  useColorScheme,
} from 'react-native'
import * as Network from 'expo-network'
import { qrCheckInService, currentMemberQrScope, type SignedMemberQrData } from '../services/qr-checkin'
import { authService } from '../services/auth'
import { tenantService } from '../services/tenant'
import { QrCodeView } from '../components/QrCodeView'
import { StuvinIcon } from '../components/StuvinIcon'

export interface QrCheckInModalProps {
  onClose: () => void
}

export function QrCheckInModal({ onClose }: QrCheckInModalProps) {
  const scope = useSyncExternalStore(useCallback(changed => authService.subscribe(changed), []), currentMemberQrScope)
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true })
    return () => subscription.remove()
  }, [onClose])
  return <MemberQrSession key={scope ?? 'signed-out'} scope={scope} onClose={onClose} />
}

function MemberQrSession({ scope, onClose }: QrCheckInModalProps & { scope: string | null }) {
  const { width } = useWindowDimensions()
  const isDarkMode = useColorScheme() === 'dark'
  const activeTenant = tenantService.getActiveTenant()

  const [loading, setLoading] = useState<boolean>(true)
  const [qrData, setQrData] = useState<SignedMemberQrData | null>(null)
  const [secondsRemaining, setSecondsRemaining] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const live = useRef(false), flight = useRef(false), sequence = useRef(0)
  const data = useRef<SignedMemberQrData | null>(null)
  const foreground = useRef(AppState.currentState === 'active'), connected = useRef(false)
  const run = useRef<() => Promise<void>>(async () => {})
  const probe = useRef<() => void>(() => {})
  const pause = useRef<(message: string) => void>(() => {})
  run.current = async () => {
    if (flight.current || !live.current || !foreground.current || !connected.current || !scope || currentMemberQrScope() !== scope) return
    const attempt = ++sequence.current
    const owns = () => live.current && sequence.current === attempt && currentMemberQrScope() === scope && foreground.current && connected.current
    flight.current = true; data.current = null; setQrData(null); setSecondsRemaining(0); setLoading(true); setError(null)
    try {
      const value = await qrCheckInService.getMemberQrToken(true)
      if (owns()) {
        data.current = value; setQrData(value)
        setSecondsRemaining(value ? qrCheckInService.getRemainingSeconds(value.expiresAt) : 0)
        if (!value) setError('Chưa lấy được mã hiện hành. Vui lòng thử lại hoặc liên hệ studio.')
      }
    } finally {
      if (owns()) { flight.current = false; setLoading(false) }
    }
  }
  useEffect(() => {
    live.current = true
    let networkVersion = 0
    pause.current = message => {
      sequence.current++; flight.current = false; data.current = null; qrCheckInService.clear()
      if (live.current) { setQrData(null); setSecondsRemaining(0); setLoading(false); setError(message) }
    }
    const networkChanged = (state: Network.NetworkState) => {
      networkVersion++
      connected.current = state.isConnected === true && state.isInternetReachable !== false
      if (!connected.current) pause.current('Mã đang ẩn. Kết nối mạng để lấy mã mới.')
      else if (foreground.current && !data.current) void run.current()
    }
    probe.current = () => {
      const version = ++networkVersion
      void Network.getNetworkStateAsync().then(state => {
        if (live.current && version === networkVersion) networkChanged(state)
      }).catch(() => {
        if (live.current && version === networkVersion) { connected.current = false; pause.current('Chưa kiểm tra được kết nối. Vui lòng thử lại.') }
      })
    }
    const network = Network.addNetworkStateListener(networkChanged)
    const app = AppState.addEventListener('change', state => {
      foreground.current = state === 'active'
      if (!foreground.current) pause.current('Mã đang ẩn. Mở lại ứng dụng để lấy mã mới.')
      else { connected.current = false; probe.current() }
    })
    const blur = AppState.addEventListener('blur', () => { foreground.current = false; pause.current('Mã đang ẩn. Mở lại ứng dụng để lấy mã mới.') })
    const focus = AppState.addEventListener('focus', () => {
      foreground.current = AppState.currentState === 'active'
      if (foreground.current) { connected.current = false; probe.current() }
    })
    const signal = authService.getAbortSignal()
    const changedScope = () => pause.current('Tài khoản, phiên đăng nhập hoặc studio đã thay đổi. Vui lòng mở lại mã check-in.')
    signal.addEventListener('abort', changedScope, { once: true })
    const interval = setInterval(() => {
      if (!data.current || !foreground.current || !connected.current) return
      const remaining = qrCheckInService.getRemainingSeconds(data.current.expiresAt)
      setSecondsRemaining(remaining)
      if (remaining <= 5) void run.current()
    }, 1000)
    if (scope) probe.current()
    else pause.current('Vui lòng đăng nhập và chọn studio có quyền truy cập để lấy mã check-in.')
    return () => {
      live.current = false; networkVersion++; sequence.current++; data.current = null; flight.current = false
      qrCheckInService.clear(); clearInterval(interval)
      network.remove(); app.remove(); blur.remove(); focus.remove(); signal.removeEventListener('abort', changedScope)
    }
  }, [scope])
  const refresh = () => {
    if (flight.current || !scope || currentMemberQrScope() !== scope) return
    pause.current('Đang kiểm tra kết nối…'); probe.current()
  }

  return (
    <ScrollView
      style={styles.screen}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={[
        styles.overlay,
        { backgroundColor: isDarkMode ? 'rgba(15, 23, 42, 0.95)' : 'rgba(15, 23, 42, 0.7)' },
      ]}
    >
      <View
        style={[
          styles.modalCard,
          {
            backgroundColor: isDarkMode ? '#1e293b' : '#ffffff',
            borderColor: isDarkMode ? '#334155' : '#e2e8f0',
          },
        ]}
      >
        {/* Header with Close */}
        <View style={styles.header}>
          <View style={{ flex: 1, paddingRight: 8 }}>
            <Text style={[styles.headerTitle, { color: isDarkMode ? '#f8fafc' : '#0f172a' }]}>
              Thẻ Check-in Hội Viên
            </Text>
            <Text style={[styles.headerSub, { color: isDarkMode ? '#94a3b8' : '#64748b' }]}>
              {qrData?.organizationName ?? activeTenant?.name ?? 'Chưa chọn studio'}
            </Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel="Đóng mã check-in" onPress={onClose} style={styles.closeBtn}>
            <Text style={styles.closeText}>✕</Text>
          </Pressable>
        </View>

        {/* QR Code Container */}
        <View style={styles.qrContainer}>
          {loading && !qrData ? (
            <ActivityIndicator size="large" color="#4f46e5" style={{ height: 220 }} />
          ) : qrData ? (
            <View style={styles.qrWrap}>
              <QrCodeView value={qrData.token} size={220} maxSize={Math.min(width - 26, 378)} isDarkMode={isDarkMode} />
              <View style={styles.countdownBadge}>
                <Text style={styles.countdownText}>
                  Tự động đổi mã sau: <Text style={styles.countdownBold}>{secondsRemaining}s</Text>
                </Text>
              </View>
            </View>
          ) : (
            <View style={styles.errorBox}>
              <Text accessibilityRole="alert" style={styles.errorText}>{error ?? 'Không thể tạo mã điểm danh'}</Text>
              <Pressable accessibilityRole="button" disabled={!scope || loading} onPress={refresh} style={styles.retryBtn}>
                <Text style={styles.retryText}>Thử lại</Text>
              </Pressable>
            </View>
          )}
        </View>

        {/* Member Meta */}
        <View
          style={[
            styles.memberInfoBox,
            {
              backgroundColor: isDarkMode ? '#0f172a' : '#f8fafc',
              borderColor: isDarkMode ? '#334155' : '#e2e8f0',
            },
          ]}
        >
          <Text style={[styles.memberName, { color: isDarkMode ? '#f8fafc' : '#0f172a' }]}>
            {qrData?.customerName ?? 'Chưa có thông tin học viên'}
          </Text>
          <Text style={[styles.memberSecurity, { color: '#4f46e5' }]}>
            {qrData ? 'Mã chỉ có hiệu lực trong thời gian hiển thị.' : 'Chỉ hiển thị thông tin sau khi studio cấp mã hiện hành.'}
          </Text>
        </View>

        {/* Action Button */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Làm mới mã QR"
          accessibilityState={{ disabled: loading || !scope }}
          disabled={loading || !scope}
          onPress={refresh}
          style={({ pressed }) => [
            styles.refreshButton,
            { opacity: pressed || loading ? 0.8 : 1 },
          ]}
        >
          {loading ? (
            <ActivityIndicator color="#ffffff" />
          ) : (
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
              <StuvinIcon name="ArrowsClockwise" size={16} color="#ffffff" />
              <Text style={styles.refreshBtnText}>Làm mới mã QR</Text>
            </View>
          )}
        </Pressable>
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  overlay: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 12,
  },
  modalCard: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 24,
    borderWidth: 1,
    padding: 20,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.2,
    shadowRadius: 16,
    elevation: 8,
  },
  header: {
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 16,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '800',
  },
  headerSub: {
    fontSize: 14,
    lineHeight: 20,
    marginTop: 2,
  },
  closeBtn: {
    width: 44,
    height: 44,
    borderRadius: 16,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#64748b',
  },
  qrContainer: {
    alignSelf: 'stretch',
    marginHorizontal: -20,
    alignItems: 'center',
    justifyContent: 'center',
    marginVertical: 8,
  },
  qrWrap: {
    alignItems: 'center',
  },
  countdownBadge: {
    marginTop: 12,
    backgroundColor: '#ede9fe',
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 12,
  },
  countdownText: {
    color: '#4f46e5',
    fontSize: 12,
    fontWeight: '600',
  },
  countdownBold: {
    fontWeight: '800',
  },
  errorBox: {
    minHeight: 220,
    alignItems: 'center',
    justifyContent: 'center',
  },
  errorText: {
    color: '#ef4444',
    fontSize: 16,
    lineHeight: 24,
    textAlign: 'center',
    marginBottom: 10,
  },
  retryBtn: {
    minHeight: 44,
    justifyContent: 'center',
    backgroundColor: '#4f46e5',
    paddingVertical: 6,
    paddingHorizontal: 14,
    borderRadius: 8,
  },
  retryText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '700',
  },
  memberInfoBox: {
    width: '100%',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    marginVertical: 14,
    alignItems: 'center',
  },
  memberName: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 4,
  },
  memberSecurity: {
    fontSize: 14,
    lineHeight: 20,
    fontWeight: '600',
    textAlign: 'center',
  },
  refreshButton: {
    width: '100%',
    backgroundColor: '#4f46e5',
    height: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  refreshBtnText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '700',
  },
})
