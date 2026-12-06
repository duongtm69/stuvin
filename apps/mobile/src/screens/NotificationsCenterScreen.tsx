/** Customer notifications from the authenticated customer API. */
import { useEffect, useRef, useState } from 'react'
import { View, Text, Pressable, ScrollView, RefreshControl, StyleSheet, useColorScheme } from 'react-native'
import { mobileApiClient } from '../services/api'
import { pushNotificationService } from '../services/push'
import { type AppScreen, type RouteParams } from '../navigation/routes'

export interface NotificationsCenterScreenProps {
  onNavigate?: (screen: AppScreen, params?: RouteParams) => void
  onBack?: () => void
}

interface NotificationItem {
  id: string
  type: string
  title: string
  body: string
  createdAt: string
  readAt: string | null
}

export function NotificationsCenterScreen({ onBack }: NotificationsCenterScreenProps) {
  const dark = useColorScheme() === 'dark'
  const [notifications, setNotifications] = useState<NotificationItem[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [registering, setRegistering] = useState(false)
  const [pushMessage, setPushMessage] = useState<string | null>(null)
  const registrationBusy = useRef(false)

  async function enablePush() {
    if (registrationBusy.current) return
    registrationBusy.current = true; setRegistering(true); setPushMessage(null)
    try {
      const result = await pushNotificationService.requestPermissionAndRegister()
      setPushMessage(result.registered ? 'Đã đăng ký nhận thông báo trên thiết bị này.' : result.granted ? 'Phiên đăng nhập đã thay đổi. Vui lòng thử lại.' : 'Chưa được cấp quyền thông báo. Bạn có thể thay đổi trong cài đặt thiết bị.')
    } catch (failure) { setPushMessage(failure instanceof Error ? failure.message : 'Không thể đăng ký thông báo. Vui lòng thử lại.') }
    finally { registrationBusy.current = false; setRegistering(false) }
  }

  async function load() {
    setLoading(true)
    setError(null)
    try {
      const result = await mobileApiClient.portal.customerNotifications()
      if (!Array.isArray(result.notifications)) throw new Error('Invalid notifications response')
      setNotifications(result.notifications)
    } catch {
      setNotifications([])
      setError('Không thể tải thông báo. Vui lòng thử lại.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { void load() }, [])

  async function markRead(notificationId?: string) {
    try {
      const result = await mobileApiClient.portal.markCustomerNotificationsRead(
        notificationId ? { notificationId } : { markAll: true },
      )
      if (!result.success) throw new Error('Could not mark notifications as read')
      const now = new Date().toISOString()
      setNotifications((items) => items.map((item) =>
        !item.readAt && (!notificationId || item.id === notificationId)
          ? { ...item, readAt: now }
          : item,
      ))
    } catch {
      setError('Không thể đánh dấu đã đọc. Vui lòng thử lại.')
    }
  }

  return (
    <View style={[styles.container, { backgroundColor: dark ? '#0f172a' : '#f8fafc' }]}>
      <View style={[styles.header, { backgroundColor: dark ? '#1e293b' : '#ffffff' }]}>
        {onBack && <Pressable onPress={onBack} accessibilityRole="button"><Text style={styles.action}>❮</Text></Pressable>}
        <Text style={[styles.title, { color: dark ? '#f8fafc' : '#0f172a' }]}>Thông báo</Text>
        <Pressable onPress={() => void markRead()} disabled={!notifications.some((item) => !item.readAt)} accessibilityRole="button">
          <Text style={styles.action}>Đọc tất cả</Text>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.list} refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}>
        <Pressable accessibilityRole="button" disabled={registering} onPress={() => void enablePush()} style={styles.card}>
          <Text style={styles.action}>{registering ? 'Đang đăng ký…' : 'Bật thông báo trên thiết bị này'}</Text>
        </Pressable>
        {pushMessage ? <Text accessibilityRole="alert" style={styles.empty}>{pushMessage}</Text> : null}
        {error && <Text style={styles.error}>{error}</Text>}
        {!loading && !error && notifications.length === 0 && <Text style={styles.empty}>Bạn chưa có thông báo.</Text>}
        {notifications.map((item) => (
          <Pressable key={item.id} onPress={() => void markRead(item.id)} accessibilityRole="button"
            style={[styles.card, { backgroundColor: dark ? '#1e293b' : '#ffffff' }]}>
            <View style={styles.row}>
              <Text style={[styles.itemTitle, { color: dark ? '#f8fafc' : '#0f172a' }]}>{item.title}</Text>
              {!item.readAt && <View style={styles.dot} />}
            </View>
            <Text style={[styles.body, { color: dark ? '#cbd5e1' : '#475569' }]}>{item.body}</Text>
            <Text style={styles.date}>{new Date(item.createdAt).toLocaleString('vi-VN')}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, gap: 12 },
  title: { fontSize: 18, fontWeight: '800', flex: 1 },
  action: { color: '#4f46e5', fontWeight: '700' },
  list: { padding: 16, gap: 10, flexGrow: 1 },
  card: { padding: 14, borderRadius: 12, gap: 7 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  itemTitle: { flex: 1, fontWeight: '700', fontSize: 15 },
  body: { fontSize: 13, lineHeight: 19 },
  date: { color: '#94a3b8', fontSize: 11 },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#4f46e5' },
  error: { color: '#ef4444', textAlign: 'center' },
  empty: { color: '#64748b', textAlign: 'center', paddingVertical: 24 },
})
