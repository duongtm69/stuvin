/**
 * Payment Checkout Modal for STUVIN Mobile App
 *
 * Server-Authoritative Checkout supporting VietQR (SePay / Auto-reconciliation),
 * VNPay, and Stripe.
 *
 * Security Invariant:
 * Native client NEVER declares payment successful directly.
 * Payment activation happens strictly after authoritative server confirmation.
 */

import { useState } from 'react'
import { Image } from 'expo-image'
import {
  View,
  Text,
  Pressable,
  ScrollView,
  ActivityIndicator,
  Alert,
  StyleSheet,
  useColorScheme,
} from 'react-native'
import { mobileApiClient } from '../services/api'
import { createOperationId, executeIdempotentMutation } from '../services/idempotency'
import { SegmentedControl } from '../components/SegmentedControl'
import { StuvinIcon } from '../components/StuvinIcon'
import { type AppScreen, type RouteParams } from '../navigation/routes'

export interface PaymentCheckoutModalProps {
  offeringId?: string | undefined
  amount?: number | undefined
  purpose?: string | undefined
  serviceName?: string | undefined
  onNavigate: (screen: AppScreen, params?: RouteParams) => void
  onClose: () => void
}

type PaymentMethod = 'VIETQR' | 'VNPAY' | 'STRIPE'
type PaymentStatus = 'IDLE' | 'CHECKING' | 'PENDING' | 'SUCCESS' | 'FAILED'

export function PaymentCheckoutModal({
  offeringId,
  amount,
  purpose = 'Thanh toán gói hội viên',
  serviceName,
  onNavigate,
  onClose,
}: PaymentCheckoutModalProps) {
  const isDarkMode = useColorScheme() === 'dark'

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('VIETQR')
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('IDLE')
  const [checkout, setCheckout] = useState<{
    invoiceId: string
    paymentCode: string
    qrUrl: string | null
    totalAmount: number
    currency: string
    bankInfo: { bankCode: string; bankAccount: string; accountName?: string | null } | null
  } | null>(null)
  const [failedQr, setFailedQr] = useState<string | null>(null)
  const bankQr = (() => {
    if (!checkout?.qrUrl || !checkout.bankInfo || checkout.currency !== 'VND' || paymentStatus !== 'PENDING'
      || !Number.isSafeInteger(checkout.totalAmount) || checkout.totalAmount <= 0) return null
    try {
      const url = new URL(checkout.qrUrl), bank = checkout.bankInfo
      return url.protocol === 'https:' && url.hostname === 'img.vietqr.io' && !url.port && !url.username && !url.password && !url.hash
        && url.pathname === `/image/${encodeURIComponent(bank.bankCode.trim())}-${encodeURIComponent(bank.bankAccount.trim())}-compact2.png`
        && url.searchParams.getAll('amount').length === 1 && url.searchParams.getAll('addInfo').length === 1
        && url.searchParams.get('amount') === String(checkout.totalAmount) && url.searchParams.get('addInfo') === checkout.paymentCode
        ? checkout.qrUrl : null
    } catch { return null }
  })()

  async function handleVerifyPayment() {
    if (paymentMethod === 'STRIPE' || paymentMethod === 'VNPAY') {
      Alert.alert('Chưa Khả Dụng', 'Phương thức thanh toán này hiện chưa khả dụng trên ứng dụng.')
      return
    }

    setPaymentStatus('CHECKING')
    try {
      if (!checkout) {
        if (!offeringId) throw new Error('Chưa chọn gói hội viên.')
        const opId = createOperationId(`checkout_${offeringId}`)
        const res = await executeIdempotentMutation(opId, (key) =>
          mobileApiClient.portal.buyMembership(offeringId, { idempotencyKey: key }),
        )
        if (!res?.success || !res.invoiceId) throw new Error('Không thể tạo hóa đơn.')
        setCheckout({
          invoiceId: res.invoiceId,
          paymentCode: res.paymentCode,
          qrUrl: res.qrUrl,
          totalAmount: res.totalAmount,
          currency: res.currency,
          bankInfo: res.bankInfo,
        })
        if (res.status === 'PAID') {
          setPaymentStatus('SUCCESS')
          Alert.alert('Đơn hàng đã hoàn tất', 'Hóa đơn đã được xác nhận thanh toán.', [
            { text: 'Xem thẻ hội viên', onPress: () => { onClose(); onNavigate('Memberships') } },
            { text: 'Đóng', onPress: onClose },
          ])
          return
        }
        setPaymentStatus('PENDING')
        if (!res.qrUrl) Alert.alert('Chưa có thông tin chuyển khoản', 'Studio chưa cấu hình VietQR cho hóa đơn này.')
        return
      }

      const { invoice } = await mobileApiClient.portal.paymentStatus(checkout.invoiceId)
      if (invoice.status === 'PAID') {
        setPaymentStatus('SUCCESS')
        Alert.alert('Thanh toán đã xác nhận', 'Hóa đơn đã được thanh toán.', [
          { text: 'Xem thẻ hội viên', onPress: () => { onClose(); onNavigate('Memberships') } },
          { text: 'Đóng', onPress: onClose },
        ])
        return
      }
      setPaymentStatus('PENDING')
      Alert.alert(
        'Chưa xác nhận thanh toán',
        `Trạng thái hóa đơn: ${invoice.status}. Vui lòng kiểm tra lại sau.`,
        [{ text: 'Đã Hiểu', style: 'default' }],
      )
    } catch (err: unknown) {
      setPaymentStatus('FAILED')
      Alert.alert(
        'Không thể kiểm tra thanh toán',
        err instanceof Error ? err.message : 'Vui lòng thử lại.',
      )
    }
  }

  return (
    <View
      style={[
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
        {/* Header */}
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.title, { color: isDarkMode ? '#f8fafc' : '#0f172a' }]}>
              Thanh Toán Đơn Hàng
            </Text>
            <Text style={[styles.subtitle, { color: isDarkMode ? '#94a3b8' : '#64748b' }]}>
              {serviceName || purpose}
            </Text>
          </View>

          <Pressable onPress={onClose} style={styles.closeBtn}>
            <Text style={styles.closeText}>✕</Text>
          </Pressable>
        </View>

        {/* Amount Summary */}
        <View
          style={[
            styles.amountBox,
            {
              backgroundColor: isDarkMode ? '#0f172a' : '#f0fdf4',
              borderColor: '#86efac',
            },
          ]}
        >
          <Text style={[styles.amountLabel, { color: isDarkMode ? '#94a3b8' : '#166534' }]}>
            {checkout ? 'Tổng tiền theo hóa đơn' : 'Giá hiển thị trước khi tạo hóa đơn'}
          </Text>
          <Text style={[styles.amountValue, { color: '#16a34a' }]}>
            {checkout
              ? `${checkout.totalAmount.toLocaleString('vi-VN')} ${checkout.currency}`
              : amount != null ? `${amount.toLocaleString('vi-VN')} đ` : '—'}
          </Text>
        </View>

        {/* Payment Method Selector */}
        <SegmentedControl<PaymentMethod>
          options={[
            { id: 'VIETQR', label: 'VietQR' },
            { id: 'VNPAY', label: 'VNPay' },
            { id: 'STRIPE', label: 'Thẻ Quốc Tế' },
          ]}
          selectedId={paymentMethod}
          onSelect={setPaymentMethod}
        />

        <ScrollView style={styles.scrollBody} showsVerticalScrollIndicator={false}>
          {paymentMethod === 'VIETQR' &&
            (checkout?.qrUrl && checkout.bankInfo ? (
              <View style={styles.qrSection}>
                {/* Dynamic QR */}
                <View style={styles.qrWrapper}>
                  {bankQr && bankQr !== failedQr ? <Image source={{ uri: bankQr }} cachePolicy="none" contentFit="contain" accessible accessibilityLabel="Mã VietQR thanh toán"
                    style={{ width: 190, height: 190, backgroundColor: '#fff' }} onError={() => setFailedQr(bankQr)} />
                    : <Text style={{ color: isDarkMode ? '#f8fafc' : '#0f172a', fontSize: 16 }}>Chưa hiển thị mã thanh toán. Kiểm tra trạng thái hóa đơn hoặc liên hệ studio.</Text>}
                </View>

                {/* Bank Details */}
                <View
                  style={[
                    styles.bankDetailsBox,
                    {
                      backgroundColor: isDarkMode ? '#0f172a' : '#f8fafc',
                      borderColor: isDarkMode ? '#334155' : '#e2e8f0',
                    },
                  ]}
                >
                  <View style={styles.bankRow}>
                    <Text style={[styles.bankLabel, { color: isDarkMode ? '#94a3b8' : '#64748b' }]}>
                      Ngân hàng:
                    </Text>
                    <Text style={[styles.bankVal, { color: isDarkMode ? '#f8fafc' : '#0f172a' }]}>
                      {checkout.bankInfo.bankCode}
                    </Text>
                  </View>

                  <View style={styles.bankRow}>
                    <Text style={[styles.bankLabel, { color: isDarkMode ? '#94a3b8' : '#64748b' }]}>
                      Số tài khoản:
                    </Text>
                    <Text style={[styles.bankVal, { color: '#4f46e5', fontWeight: '800' }]}>
                      {checkout.bankInfo.bankAccount}
                    </Text>
                  </View>

                  <View style={styles.bankRow}>
                    <Text style={[styles.bankLabel, { color: isDarkMode ? '#94a3b8' : '#64748b' }]}>
                      Tên thụ hưởng:
                    </Text>
                    <Text style={[styles.bankVal, { color: isDarkMode ? '#f8fafc' : '#0f172a' }]}>
                      {checkout.bankInfo.accountName || 'Studio'}
                    </Text>
                  </View>

                  <View style={[styles.bankRow, { borderBottomWidth: 0 }]}>
                    <Text style={[styles.bankLabel, { color: isDarkMode ? '#94a3b8' : '#64748b' }]}>
                      Nội dung CK:
                    </Text>
                    <Text style={[styles.bankVal, { color: '#e11d48', fontWeight: '800' }]}>
                      {checkout.paymentCode}
                    </Text>
                  </View>
                </View>

                <Text style={[styles.instructionText, { color: isDarkMode ? '#94a3b8' : '#64748b' }]}>
                  Quét mã QR để thanh toán đúng số tiền và nội dung trên hóa đơn. Sau đó kiểm tra trạng thái thanh toán tại đây.
                </Text>
              </View>
            ) : (
              <View style={[styles.altPaymentBox, { marginTop: 24 }]}>
                <View style={{ marginBottom: 10 }}>
                  <StuvinIcon name="WarningCircle" size={32} color="#f59e0b" />
                </View>
                <Text style={[styles.altTitle, { color: isDarkMode ? '#f8fafc' : '#0f172a' }]}>
                  {checkout ? 'Chưa có VietQR cho hóa đơn' : 'Tạo hóa đơn để nhận mã thanh toán'}
                </Text>
                <Text style={[styles.altDesc, { color: isDarkMode ? '#94a3b8' : '#64748b' }]}>
                  {checkout
                    ? 'Studio chưa thiết lập thông tin nhận chuyển khoản. Vui lòng liên hệ lễ tân.'
                    : 'Giá và mã chuyển khoản sẽ được xác nhận từ server trước khi thanh toán.'}
                </Text>
              </View>
            ))}

          {paymentMethod === 'VNPAY' && (
            <View style={styles.altPaymentBox}>
              <View style={{ marginBottom: 12 }}>
                <StuvinIcon name="CreditCard" size={36} color="#4f46e5" />
              </View>
              <Text style={[styles.altTitle, { color: isDarkMode ? '#f8fafc' : '#0f172a' }]}>
                Cổng Thanh Toán VNPay (Chưa khả dụng)
              </Text>
              <Text style={[styles.altDesc, { color: isDarkMode ? '#94a3b8' : '#64748b' }]}>
                Phương thức thanh toán qua VNPAY đang được tích hợp và chưa khả dụng trên ứng dụng di động.
              </Text>
            </View>
          )}

          {paymentMethod === 'STRIPE' && (
            <View style={styles.altPaymentBox}>
              <View style={{ marginBottom: 12 }}>
                <StuvinIcon name="Lock" size={36} color="#4f46e5" />
              </View>
              <Text style={[styles.altTitle, { color: isDarkMode ? '#f8fafc' : '#0f172a' }]}>
                Thanh Toán Thẻ Quốc Tế (Chưa khả dụng)
              </Text>
              <Text style={[styles.altDesc, { color: isDarkMode ? '#94a3b8' : '#64748b' }]}>
                Cổng thanh toán thẻ quốc tế Stripe Connect đang trong giai đoạn cấu hình và chưa khả dụng trên ứng dụng.
              </Text>
            </View>
          )}
        </ScrollView>

        {/* Footer Confirmation */}
        <View style={styles.footer}>
          <Pressable
            onPress={handleVerifyPayment}
            disabled={
              paymentStatus === 'CHECKING' ||
              paymentMethod === 'VNPAY' ||
              paymentMethod === 'STRIPE' ||
              paymentStatus === 'SUCCESS'
            }
            style={({ pressed }) => [
              styles.verifyBtn,
              {
                opacity:
                  pressed ||
                  paymentStatus === 'CHECKING' ||
                  paymentMethod === 'VNPAY' ||
                  paymentMethod === 'STRIPE' ||
                  paymentStatus === 'SUCCESS'
                    ? 0.5
                    : 1,
              },
            ]}
          >
            {paymentStatus === 'CHECKING' ? (
              <ActivityIndicator color="#ffffff" />
            ) : (
              <Text style={styles.verifyBtnText}>
                {checkout ? 'Kiểm tra trạng thái thanh toán' : 'Tạo hóa đơn thanh toán'}
              </Text>
            )}
          </Pressable>
        </View>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalCard: {
    width: '100%',
    maxWidth: 400,
    maxHeight: '90%',
    borderRadius: 24,
    borderWidth: 1,
    padding: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.2,
    shadowRadius: 16,
    elevation: 8,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
  },
  subtitle: {
    fontSize: 12,
    marginTop: 2,
  },
  closeBtn: {
    width: 32,
    height: 32,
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
  amountBox: {
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    marginBottom: 12,
  },
  amountLabel: {
    fontSize: 12,
    fontWeight: '600',
  },
  amountValue: {
    fontSize: 22,
    fontWeight: '800',
    marginTop: 2,
  },
  scrollBody: {
    maxHeight: 360,
  },
  qrSection: {
    alignItems: 'center',
    paddingVertical: 6,
  },
  qrWrapper: {
    marginBottom: 12,
  },
  bankDetailsBox: {
    width: '100%',
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    marginBottom: 10,
  },
  bankRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 5,
    borderBottomWidth: 1,
    borderBottomColor: '#f1f5f9',
  },
  bankLabel: {
    fontSize: 12,
  },
  bankVal: {
    fontSize: 12,
    fontWeight: '600',
  },
  instructionText: {
    fontSize: 11,
    textAlign: 'center',
    lineHeight: 16,
  },
  altPaymentBox: {
    alignItems: 'center',
    paddingVertical: 30,
    paddingHorizontal: 16,
  },
  altTitle: {
    fontSize: 15,
    fontWeight: '700',
    textAlign: 'center',
  },
  altDesc: {
    fontSize: 12,
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 18,
  },
  footer: {
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    paddingTop: 12,
    marginTop: 10,
  },
  verifyBtn: {
    backgroundColor: '#4f46e5',
    height: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  verifyBtnText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
})
