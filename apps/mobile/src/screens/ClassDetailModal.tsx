/** Class details from the studio catalog. Booking is confirmed only by the server. */
import { useEffect, useState } from 'react'
import { View, Text, Pressable, ScrollView, ActivityIndicator, Alert, StyleSheet, useColorScheme } from 'react-native'
import { mobileApiClient } from '../services/api'
import { createOperationId, executeIdempotentMutation } from '../services/idempotency'
import { type AppScreen, type RouteParams } from '../navigation/routes'

export interface ClassDetailModalProps {
  classScheduleId?: string | undefined
  classSessionId?: string | undefined
  onNavigate: (screen: AppScreen, params?: RouteParams) => void
  onClose: () => void
}

interface ClassCatalogEntry {
  id: string
  classSessionId: string | null
  name: string
  description: string | null
  startAt: string
  endAt: string
  maxCapacity: number | null
  classType: string
  isPrivate: boolean
  enableWaitlist: boolean
  availableSpots: number | null
  isWaitlist: boolean
  bookedByMe: boolean
  price: number | null
  currency: string
  teacher: { fullName: string } | null
  room: { name: string } | null
  location: { name: string } | null
}

export function ClassDetailModal({ classScheduleId, classSessionId, onNavigate, onClose }: ClassDetailModalProps) {
  const isDarkMode = useColorScheme() === 'dark'
  const [loading, setLoading] = useState(true)
  const [bookingLoading, setBookingLoading] = useState(false)
  const [classInfo, setClassInfo] = useState<ClassCatalogEntry | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const privateCapacityMissing = Boolean(classInfo && (classInfo.isPrivate || classInfo.classType === 'PRIVATE_CLASS') && (!classInfo.maxCapacity || classInfo.maxCapacity < 1))
  const bookingDisabled = bookingLoading || Boolean(classInfo?.bookedByMe) || privateCapacityMissing || Boolean(classInfo?.isWaitlist && !classInfo.enableWaitlist)

  useEffect(() => {
    let mounted = true
    async function loadClass() {
      setLoading(true)
      setLoadError(null)
      try {
        if (!classScheduleId) throw new Error('Missing class ID')
        const response = await mobileApiClient.portal.classes()
        const match = (response.classes as ClassCatalogEntry[]).find((item) =>
          item.id === classScheduleId && (!classSessionId || item.classSessionId === classSessionId))
        if (!match) throw new Error('Class not found')
        if (mounted) setClassInfo(match)
      } catch {
        if (mounted) {
          setClassInfo(null)
          setLoadError('Không thể tải thông tin lớp học. Vui lòng thử lại.')
        }
      } finally {
        if (mounted) setLoading(false)
      }
    }
    void loadClass()
    return () => { mounted = false }
  }, [classScheduleId, classSessionId])

  async function handleConfirmBooking() {
    if (!classInfo) return
    setBookingLoading(true)
    const opId = createOperationId(`class_book_${classInfo.classSessionId || classInfo.id}`)
    try {
      const response = await executeIdempotentMutation(opId, (key) =>
        mobileApiClient.portal.bookClass(classInfo.id, {
          ...(classInfo.classSessionId ? { classSessionId: classInfo.classSessionId } : {}),
          idempotencyKey: key,
        }),
      )
      if (!response.success) {
        Alert.alert('Không thể đặt chỗ', response.message || 'Vui lòng thử lại.')
        return
      }
      Alert.alert('Đã ghi nhận đặt chỗ', response.message || `Đã đặt lớp ${classInfo.name}.`, [
        { text: 'Xem lịch của tôi', onPress: () => { onClose(); onNavigate('CustomerBookings') } },
        { text: 'Đóng', onPress: onClose },
      ])
    } catch (error) {
      Alert.alert('Không thể đặt chỗ', error instanceof Error ? error.message : 'Vui lòng thử lại.')
    } finally {
      setBookingLoading(false)
    }
  }

  return (
    <View style={[styles.overlay, { backgroundColor: isDarkMode ? 'rgba(15, 23, 42, 0.9)' : 'rgba(15, 23, 42, 0.6)' }]}>
      <View style={[styles.modalCard, { backgroundColor: isDarkMode ? '#1e293b' : '#ffffff' }]}>
        <View style={styles.sheetHandle} />
        <View style={styles.header}>
          <Text style={[styles.title, { color: isDarkMode ? '#f8fafc' : '#0f172a' }]}>
            {classInfo?.name || 'Thông tin lớp học'}
          </Text>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Đóng" style={styles.closeBtn}>
            <Text style={styles.closeText}>✕</Text>
          </Pressable>
        </View>
        {loading ? <ActivityIndicator size="large" color="#4f46e5" /> : loadError ? (
          <Text style={styles.errorText}>{loadError}</Text>
        ) : classInfo ? (
          <>
            <ScrollView contentContainerStyle={styles.content}>
              <Text style={[styles.bodyText, { color: isDarkMode ? '#cbd5e1' : '#334155' }]}>
                {new Date(classInfo.startAt).toLocaleString('vi-VN')} – {new Date(classInfo.endAt).toLocaleTimeString('vi-VN')}
              </Text>
              <Text style={[styles.bodyText, { color: isDarkMode ? '#cbd5e1' : '#334155' }]}>
                Giáo viên: {classInfo.teacher?.fullName || 'Chưa phân công'}
              </Text>
              <Text style={[styles.bodyText, { color: isDarkMode ? '#cbd5e1' : '#334155' }]}>
                Địa điểm: {classInfo.room?.name || classInfo.location?.name || 'Chưa xếp phòng'}
              </Text>
              <Text style={[styles.bodyText, { color: isDarkMode ? '#cbd5e1' : '#334155' }]}>
                {privateCapacityMissing
                  ? 'Lớp riêng tư chưa thiết lập sĩ số'
                  : classInfo.maxCapacity == null
                    ? 'Số chỗ không giới hạn'
                  : classInfo.isWaitlist ? classInfo.enableWaitlist ? 'Hết chỗ, có thể đăng ký hàng chờ' : 'Hết chỗ'
                    : `Còn ${classInfo.availableSpots ?? 0}/${classInfo.maxCapacity} chỗ`}
              </Text>
              {classInfo.price != null && <Text style={[styles.bodyText, { color: '#4f46e5', fontWeight: '700' }]}>
                Giá lớp: {classInfo.price.toLocaleString('vi-VN')} {classInfo.currency}
              </Text>}
              {classInfo.description && <Text style={[styles.description, { color: isDarkMode ? '#cbd5e1' : '#334155' }]}>
                {classInfo.description}
              </Text>}
            </ScrollView>
            <Pressable
              onPress={handleConfirmBooking}
              disabled={bookingDisabled}
              style={[styles.confirmButton, bookingDisabled && styles.disabledButton]}
            >
              {bookingLoading ? <ActivityIndicator color="#ffffff" /> : (
                <Text style={styles.confirmText}>
                  {classInfo.bookedByMe ? 'Bạn đã đăng ký lớp này' : privateCapacityMissing ? 'Chưa mở đặt chỗ' : classInfo.isWaitlist ? classInfo.enableWaitlist ? 'Vào hàng chờ' : 'Hết chỗ' : 'Đặt chỗ'}
                </Text>
              )}
            </Pressable>
          </>
        ) : null}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end' },
  modalCard: { borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, maxHeight: '85%' },
  sheetHandle: { width: 36, height: 4, borderRadius: 2, backgroundColor: '#cbd5e1', alignSelf: 'center', marginBottom: 14 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  title: { fontSize: 20, fontWeight: '800', flex: 1, marginRight: 12 },
  closeBtn: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#f1f5f9', alignItems: 'center', justifyContent: 'center' },
  closeText: { fontSize: 16, color: '#64748b', fontWeight: '700' },
  content: { gap: 12, paddingBottom: 20 },
  bodyText: { fontSize: 14, lineHeight: 20 },
  description: { fontSize: 14, lineHeight: 22, marginTop: 8 },
  errorText: { color: '#ef4444', textAlign: 'center', paddingVertical: 30 },
  confirmButton: { backgroundColor: '#4f46e5', borderRadius: 12, paddingVertical: 14, alignItems: 'center' },
  disabledButton: { opacity: 0.5 },
  confirmText: { color: '#ffffff', fontWeight: '700', fontSize: 14 },
})
