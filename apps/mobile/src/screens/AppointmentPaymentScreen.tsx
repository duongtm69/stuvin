import { useEffect, useMemo, useRef, useState } from 'react'
import { AppState, BackHandler, View, Text, Pressable, ScrollView, ActivityIndicator, StyleSheet, useColorScheme } from 'react-native'
import { Image } from 'expo-image'
import * as Network from 'expo-network'
import { customerBookingStatusLabel, formatAppointmentMoney, type CustomerAppointmentPurchaseView } from '@stuvin/api-client'
import { mobileApiClient } from '../services/api'
import { authService } from '../services/auth'
import { useNativeScope } from '../services/use-cursor-resource'
import { isCurrentAppointmentPurchaseScope, parseAppointmentPurchase, type AppointmentPurchaseScope } from '../services/appointment-purchase'
import { colors } from '../theme/tokens'

export interface AppointmentPaymentScreenProps {
  appointmentId?: string | undefined
  organizationId?: string | undefined
  viewerUserId?: string | undefined
  viewerSessionId?: string | undefined
  viewerGeneration?: number | undefined
  onClose: () => void
}

export function AppointmentPaymentScreen(props: AppointmentPaymentScreenProps) {
  useNativeScope()
  const { appointmentId, organizationId, viewerUserId, viewerSessionId, viewerGeneration, onClose } = props
  const palette = colors[useColorScheme() === 'dark' ? 'dark' : 'light']
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true })
    return () => subscription.remove()
  }, [onClose])
  const scope = useMemo(() => appointmentId && organizationId && viewerUserId && viewerSessionId && viewerGeneration !== undefined
    ? { appointmentId, organizationId, viewerUserId, viewerSessionId, generation: viewerGeneration } : null,
  [appointmentId, organizationId, viewerUserId, viewerSessionId, viewerGeneration])
  if (!scope || !isCurrentAppointmentPurchaseScope(scope)) return <View style={[styles.container, { backgroundColor: palette.bgApp }]}>
    <Text accessibilityRole="alert" style={[styles.body, { color: palette.textPrimary }]}>Tài khoản, phiên đăng nhập hoặc studio đã thay đổi. Vui lòng mở lại thanh toán từ lịch đặt hiện tại.</Text>
    <Pressable accessibilityRole="button" onPress={onClose} style={styles.button}><Text style={styles.buttonText}>Về lịch đặt</Text></Pressable>
  </View>
  return <AppointmentPaymentSession key={JSON.stringify(scope)} scope={scope} onClose={onClose} />
}

function AppointmentPaymentSession({ scope, onClose }: { scope: AppointmentPurchaseScope; onClose: () => void }) {
  const palette = colors[useColorScheme() === 'dark' ? 'dark' : 'light']
  const [data, setData] = useState<CustomerAppointmentPurchaseView | null>(null)
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null)
  const [failedQr, setFailedQr] = useState<string | null>(null)
  const live = useRef(false), flight = useRef(false), sequence = useRef(0), controller = useRef<AbortController | null>(null)
  const foreground = useRef(AppState.currentState === 'active'), connected = useRef(false)
  const run = useRef<(create?: boolean) => Promise<void>>(async () => {})
  run.current = async (create = false) => {
    if (flight.current || !live.current || !foreground.current || !connected.current || !isCurrentAppointmentPurchaseScope(scope)) return
    const request = new AbortController(), attempt = ++sequence.current
    controller.current = request; flight.current = true; setBusy(true); setError(null); setData(null)
    const owns = () => live.current && sequence.current === attempt && controller.current === request
    const fresh = () => owns() && !request.signal.aborted && foreground.current && connected.current && isCurrentAppointmentPurchaseScope(scope)
    try {
      const read = async (write = false) => {
        if (!fresh()) throw new Error('Phiên thanh toán đã thay đổi. Vui lòng mở lại từ lịch đặt.')
        const result = await (write ? mobileApiClient.portal.createAppointmentPurchase : mobileApiClient.portal.appointmentPurchase)(scope, { signal: request.signal })
        if (!fresh()) throw new Error('Phiên thanh toán đã thay đổi. Vui lòng mở lại từ lịch đặt.')
        return parseAppointmentPurchase(result.data, scope)
      }
      let value = await read()
      if (create && value.canStart) {
        const saved = await read(true)
        value = await read()
        if (saved.receipt && saved.receipt.invoiceId !== value.receipt?.invoiceId)
          throw new Error('Chưa đối chiếu được kết quả tạo đơn. Hãy kiểm tra lại đơn hiện có.')
      }
      if (fresh()) { setFailedQr(null); setData(value) }
    } catch (cause) {
      if (owns()) { setData(null); setError(cause instanceof Error ? cause.message : 'Chưa xác định được kết quả thanh toán.') }
    } finally {
      if (owns()) { controller.current = null; flight.current = false; setBusy(false) }
    }
  }
  const probe = useRef<() => void>(() => {})
  useEffect(() => {
    live.current = true
    let networkVersion = 0
    const pause = (message: string) => {
      sequence.current++; controller.current?.abort(); controller.current = null; flight.current = false
      if (live.current) { setData(null); setBusy(false); setError(message) }
    }
    const networkChanged = (state: Network.NetworkState) => {
      networkVersion++
      connected.current = state.isConnected === true && state.isInternetReachable !== false
      if (!connected.current) pause('Thông tin thanh toán đang ẩn. Kết nối mạng để kiểm tra lại đơn hiện có.')
      else if (foreground.current) void run.current()
    }
    probe.current = () => {
      const version = ++networkVersion
      void Network.getNetworkStateAsync().then(state => {
        if (live.current && version === networkVersion) networkChanged(state)
      }).catch(() => { if (live.current && version === networkVersion) { connected.current = false; pause('Chưa kiểm tra được kết nối. Vui lòng thử lại.') } })
    }
    const network = Network.addNetworkStateListener(networkChanged)
    const app = AppState.addEventListener('change', state => {
      foreground.current = state === 'active'
      if (!foreground.current) pause('Thông tin thanh toán đang ẩn. Mở lại ứng dụng để kiểm tra đơn hiện có.')
      else { connected.current = false; probe.current() }
    })
    const blur = AppState.addEventListener('blur', () => { foreground.current = false; pause('Thông tin thanh toán đang ẩn. Mở lại ứng dụng để kiểm tra đơn hiện có.') })
    const focus = AppState.addEventListener('focus', () => {
      foreground.current = AppState.currentState === 'active'
      if (foreground.current) { connected.current = false; probe.current() }
    })
    const generationSignal = authService.getAbortSignal()
    const changedScope = () => pause('Phiên thanh toán đã thay đổi. Vui lòng mở lại từ lịch đặt hiện tại.')
    generationSignal.addEventListener('abort', changedScope, { once: true })
    probe.current()
    const timer = setInterval(() => { if (foreground.current) probe.current() }, 15000)
    return () => {
      live.current = false; sequence.current++; controller.current?.abort(); flight.current = false
      networkVersion++; network.remove(); app.remove(); blur.remove(); focus.remove(); generationSignal.removeEventListener('abort', changedScope); clearInterval(timer)
    }
  }, [scope])
  const receipt = data?.receipt
  const displayedAttempt = sequence.current
  return <View style={[styles.container, { backgroundColor: palette.bgApp }]}>
    <View style={[styles.header, { borderColor: palette.borderDefault }]}>
      <Text accessibilityRole="header" style={[styles.title, { color: palette.textPrimary }]}>Thanh toán lịch hẹn</Text>
      <Pressable accessibilityRole="button" onPress={onClose} style={styles.close}><Text style={[styles.body, { color: palette.textPrimary }]}>Đóng</Text></Pressable>
    </View>
    <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.content}>
      {busy ? <View accessibilityLiveRegion="polite"><ActivityIndicator /><Text style={[styles.body, { color: palette.textPrimary }]}>Đang kiểm tra đơn thanh toán…</Text></View> : null}
      {error ? <Text accessibilityRole="alert" style={[styles.body, { color: palette.textPrimary }]}>{error} Chưa gửi yêu cầu thay thế. Hãy kiểm tra lại đơn hiện có.</Text> : null}
      {data ? <View style={styles.details}>
        <Text style={[styles.body, { color: palette.textPrimary }]}>Trạng thái lịch: {customerBookingStatusLabel(data.appointmentStatus)}</Text>
        <Text accessibilityLiveRegion="polite" style={[styles.body, { color: palette.textPrimary }]}>{data.message}</Text>
        {data.totalAmount !== null && data.currency ? <Text style={[styles.body, { color: palette.textPrimary }]}>Giá lịch hẹn: {formatAppointmentMoney(data.totalAmount, data.currency)}</Text> : null}
        {receipt ? <View style={[styles.receipt, { backgroundColor: palette.bgSurface, borderColor: palette.borderDefault }]}>
          <Text style={[styles.label, { color: palette.textSecondary }]}>Mã đơn</Text>
          <Text selectable style={[styles.body, { color: palette.textPrimary }]}>{receipt.invoiceId}</Text>
          <Text style={[styles.body, { color: palette.textPrimary }]}>Tổng tiền trên đơn: {formatAppointmentMoney(receipt.totalAmount, receipt.currency)}</Text>
          <Text style={[styles.body, { color: palette.textPrimary }]}>Đã ghi nhận thu: {formatAppointmentMoney(receipt.capturedAmount, receipt.currency)}</Text>
          <Text style={[styles.body, { color: palette.textPrimary }]}>Còn phải thanh toán: {formatAppointmentMoney(receipt.outstandingAmount, receipt.currency)}</Text>
          {receipt.refundedAmount !== '0.0000' ? <Text style={[styles.body, { color: palette.textPrimary }]}>Đã hoàn tiền: {formatAppointmentMoney(receipt.refundedAmount, receipt.currency)}</Text> : null}
        </View> : null}
        {receipt?.canPay ? <View style={styles.details}>
          {data.qrUrl && data.bankInfo ? <>
            {failedQr !== data.qrUrl ? <Image source={{ uri: data.qrUrl }} accessibilityLabel="Mã VietQR thanh toán lịch hẹn" accessible cachePolicy="none" contentFit="contain" recyclingKey={data.qrUrl} style={styles.qr} onError={() => {
              if (live.current && sequence.current === displayedAttempt && foreground.current && connected.current && isCurrentAppointmentPurchaseScope(scope)) setFailedQr(data.qrUrl)
            }} /> : <Text style={[styles.body, { color: palette.textPrimary }]}>Chưa tải được ảnh VietQR. Kiểm tra thông tin ngân hàng hoặc liên hệ studio.</Text>}
            <Text selectable style={[styles.body, { color: palette.textPrimary }]}>Ngân hàng: {data.bankInfo.bankCode} · Số tài khoản: {data.bankInfo.bankAccount}</Text>
            <Text selectable style={[styles.body, { color: palette.textPrimary }]}>Nội dung chuyển khoản: {receipt.paymentCode}</Text>
          </> : <Text style={[styles.body, { color: palette.textPrimary }]}>Vui lòng liên hệ studio để thanh toán bằng phương thức được hỗ trợ cho {receipt.currency}.</Text>}
          <Text style={[styles.body, { color: palette.textSecondary }]}>Trước khi chuyển khoản, kiểm tra đúng số tiền còn lại và người nhận trên ứng dụng ngân hàng. Đơn chỉ hoàn tất sau khoản thu đã xác minh.</Text>
        </View> : null}
        {data.canStart ? <Pressable accessibilityRole="button" onPress={() => void run.current(true)} style={styles.button}><Text style={styles.buttonText}>Tạo đơn và xem hướng dẫn</Text></Pressable> : null}
      </View> : null}
      <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy} onPress={() => probe.current()} style={[styles.secondary, { borderColor: palette.borderStrong }]}><Text style={[styles.body, { color: palette.textPrimary }]}>Kiểm tra thanh toán</Text></Pressable>
    </ScrollView>
  </View>
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { paddingHorizontal: 16, paddingVertical: 8, borderBottomWidth: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { flex: 1, fontSize: 20, fontWeight: '700', lineHeight: 28 },
  close: { minHeight: 44, minWidth: 56, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 16, paddingBottom: 40, gap: 20 },
  details: { gap: 16 },
  body: { fontSize: 16, lineHeight: 24, flexShrink: 1 },
  label: { fontSize: 14, lineHeight: 20 },
  receipt: { padding: 16, gap: 12, borderRadius: 12, borderWidth: 1 },
  qr: { width: 224, maxWidth: '100%', aspectRatio: 1, alignSelf: 'center', backgroundColor: '#ffffff' },
  button: { minHeight: 48, padding: 12, borderRadius: 10, backgroundColor: colors.light.primaryHover, alignItems: 'center', justifyContent: 'center' },
  buttonText: { fontSize: 16, lineHeight: 24, fontWeight: '600', textAlign: 'center', color: colors.light.textInverse },
  secondary: { minHeight: 48, padding: 12, borderWidth: 1, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
})
