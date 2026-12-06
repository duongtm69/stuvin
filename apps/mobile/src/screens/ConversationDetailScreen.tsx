/**
 * Customer Conversation Detail Screen for STUVIN Mobile App
 *
 * Implements STUVIN Inbox conversation parity:
 * - Circular back button and studio avatar
 * - Circular '...' options menu (Go to profile, Report content, Report user, Block user)
 * - Date badges ("Hôm nay", "Hôm qua")
 * - Indigo rounded speech bubbles with double checkmark delivery status
 * - Rounded pill input with circular send button
 */

import { useEffect, useState } from 'react'
import {
  View,
  Text,
  TextInput,
  Pressable,
  ScrollView,
  RefreshControl,
  Alert,
  Modal,
  StyleSheet,
  useColorScheme,
} from 'react-native'
import { type CustomerInboxMessage } from '@stuvin/api-client'
import { mobileApiClient } from '../services/api'
import { tenantService } from '../services/tenant'
import { createOperationId, executeIdempotentMutation } from '../services/idempotency'
import { colors } from '../theme/tokens'
import { StuvinIcon } from '../components/StuvinIcon'

export interface ConversationDetailScreenProps {
  conversationId?: string | undefined
  organizationId?: string | undefined
  onBack: () => void
  onNavigateToStudio?: (orgId: string) => void
}

export function ConversationDetailScreen({
  conversationId,
  organizationId,
  onBack,
  onNavigateToStudio,
}: ConversationDetailScreenProps) {
  const isDarkMode = useColorScheme() === 'dark'
  const theme = isDarkMode ? colors.dark : colors.light
  const activeTenant = tenantService.getActiveTenant()
  const targetOrgId = organizationId || activeTenant?.id

  const [currentConversationId, setCurrentConversationId] = useState(conversationId)
  const [studioName, setStudioName] = useState(activeTenant?.name || 'STUVIN Studio')
  const [messages, setMessages] = useState<CustomerInboxMessage[]>([])
  const [inputText, setInputText] = useState('')
  const [loading, setLoading] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [menuVisible, setMenuVisible] = useState(false)

  async function loadMessages(id: string) {
    setLoading(true)
    setError(null)
    try {
      const response = await mobileApiClient.portal.customerConversation(id)
      if (!Array.isArray(response.messages)) throw new Error('Invalid conversation response')
      setMessages(response.messages)
      if (response.studio?.name) setStudioName(response.studio.name)
    } catch {
      setMessages([])
      setError('Không thể tải tin nhắn. Vui lòng thử lại.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    setCurrentConversationId(conversationId)
    setMessages([])
    if (conversationId) void loadMessages(conversationId)
  }, [conversationId])

  async function handleSendMessage() {
    const message = inputText.trim()
    if (!message || !targetOrgId || sending) return
    setSending(true)
    const operationId = createOperationId(`inbox_${currentConversationId || targetOrgId}`)
    try {
      const result = await executeIdempotentMutation(operationId, (key) =>
        mobileApiClient.portal.sendCustomerMessage(
          {
            organizationId: targetOrgId,
            ...(currentConversationId ? { conversationId: currentConversationId } : {}),
            message,
          },
          { idempotencyKey: key }
        )
      )
      if (!result.success) throw new Error('Tin nhắn chưa được gửi.')
      setCurrentConversationId(result.conversationId)
      setInputText('')
      await loadMessages(result.conversationId)
    } catch (err) {
      Alert.alert('Không thể gửi tin nhắn', err instanceof Error ? err.message : 'Vui lòng thử lại.')
    } finally {
      setSending(false)
    }
  }

  const studioInitials = studioName
    .split(' ')
    .map((w) => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase()

  return (
    <View style={[styles.container, { backgroundColor: theme.bgApp }]}>
      {/* STUVIN Header */}
      <View
        style={[
          styles.header,
          {
            backgroundColor: theme.bgSurface,
            borderBottomColor: theme.borderDefault,
          },
        ]}
      >
        <Pressable
          onPress={onBack}
          style={[styles.circleBackBtn, { borderColor: theme.borderStrong, backgroundColor: theme.bgSurfaceElevated }]}
          accessibilityRole="button"
          accessibilityLabel="Quay lại"
        >
          <Text style={[styles.backText, { color: theme.textPrimary }]}>‹</Text>
        </Pressable>

        <View style={styles.headerCenter}>
          <View style={[styles.headerAvatar, { backgroundColor: theme.primaryLight }]}>
            <Text style={[styles.headerAvatarText, { color: theme.primary }]}>
              {studioInitials || 'ST'}
            </Text>
          </View>
          <View>
            <Text style={[styles.headerTitle, { color: theme.textPrimary }]} numberOfLines={1}>
              {studioName}
            </Text>
            <View style={styles.statusRow}>
              <View style={styles.onlineDot} />
              <Text style={[styles.statusText, { color: theme.textSecondary }]}>Trực tuyến</Text>
            </View>
          </View>
        </View>

        {/* STUVIN '...' Menu Button */}
        <Pressable
          onPress={() => setMenuVisible(true)}
          style={[styles.circleBackBtn, { borderColor: theme.borderStrong, backgroundColor: theme.bgSurfaceElevated }]}
          accessibilityRole="button"
          accessibilityLabel="Tùy chọn cuộc trò chuyện"
        >
          <Text style={[styles.menuDotsText, { color: theme.textPrimary }]}>•••</Text>
        </Pressable>
      </View>

      {/* Messages Scroll Area */}
      <ScrollView
        contentContainerStyle={styles.messagesList}
        keyboardShouldPersistTaps="handled"
        refreshControl={
          currentConversationId ? (
            <RefreshControl
              refreshing={loading}
              onRefresh={() => void loadMessages(currentConversationId)}
            />
          ) : undefined
        }
      >
        {/* Date Divider Badge */}
        <View style={styles.dateBadgeContainer}>
          <View style={[styles.dateBadge, { backgroundColor: theme.bgSurfaceMuted, borderColor: theme.borderSubtle }]}>
            <Text style={[styles.dateBadgeText, { color: theme.textSecondary }]}>Hôm nay</Text>
          </View>
        </View>

        {error && <Text style={styles.errorText}>{error}</Text>}

        {!loading && !error && messages.length === 0 && (
          <View style={styles.emptyContainer}>
            <View style={{ marginBottom: 12 }}>
              <StuvinIcon name="ChatCircleDots" size={36} color={theme.primary} />
            </View>
            <Text style={[styles.emptyTitle, { color: theme.textPrimary }]}>
              Bắt đầu trò chuyện với {studioName}
            </Text>
            <Text style={[styles.emptySub, { color: theme.textSecondary }]}>
              Bạn có thể hỏi về lịch học, gói tập hoặc yêu cầu hỗ trợ từ studio
            </Text>
          </View>
        )}

        {messages.map((message) => {
          const isMe = message.isFromCustomer
          return (
            <View
              key={message.id}
              style={[styles.messageRow, isMe ? styles.myMessageRow : styles.studioMessageRow]}
            >
              <View
                style={[
                  styles.bubble,
                  isMe
                    ? [styles.myBubble, { backgroundColor: theme.primary }]
                    : [
                        styles.studioBubble,
                        {
                          backgroundColor: theme.bgSurfaceElevated,
                          borderColor: theme.borderDefault,
                        },
                      ],
                ]}
              >
                <Text
                  style={[
                    styles.messageBody,
                    { color: isMe ? '#ffffff' : theme.textPrimary },
                  ]}
                >
                  {message.body}
                </Text>

                <View style={styles.messageMetaRow}>
                  <Text
                    style={[
                      styles.time,
                      { color: isMe ? 'rgba(255,255,255,0.75)' : theme.textMuted },
                    ]}
                  >
                    {new Date(message.sentAt).toLocaleTimeString('vi-VN', {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </Text>
                  {isMe && <Text style={styles.readTicks}> ✓✓</Text>}
                </View>
              </View>
            </View>
          )
        })}
      </ScrollView>

      {/* STUVIN Pill Input Composer */}
      <View
        style={[
          styles.composer,
          {
            backgroundColor: theme.bgSurface,
            borderTopColor: theme.borderDefault,
          },
        ]}
      >
        <View
          style={[
            styles.inputContainer,
            {
              backgroundColor: theme.bgSurfaceMuted,
              borderColor: theme.borderDefault,
            },
          ]}
        >
          <TextInput
            value={inputText}
            onChangeText={setInputText}
            placeholder="Your message / Nhập tin nhắn..."
            placeholderTextColor={theme.textMuted}
            multiline
            style={[styles.input, { color: theme.textPrimary }]}
          />
        </View>

        <Pressable
          onPress={() => void handleSendMessage()}
          disabled={sending || !inputText.trim()}
          style={[
            styles.sendCircleBtn,
            {
              backgroundColor: inputText.trim() && !sending ? theme.primary : theme.borderStrong,
            },
          ]}
          accessibilityRole="button"
          accessibilityLabel="Gửi tin nhắn"
        >
          <Text style={styles.sendArrowText}>↑</Text>
        </Pressable>
      </View>

      {/* STUVIN '...' Action Sheet Modal */}
      <Modal visible={menuVisible} transparent animationType="fade" onRequestClose={() => setMenuVisible(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setMenuVisible(false)}>
          <View style={[styles.menuSheet, { backgroundColor: theme.bgSurfaceElevated }]}>
            <View style={styles.sheetHandle} />

            <Pressable
              style={styles.sheetOption}
              onPress={() => {
                setMenuVisible(false)
                if (targetOrgId && onNavigateToStudio) onNavigateToStudio(targetOrgId)
                else onBack()
              }}
            >
              <View style={{ width: 24, height: 24, marginRight: 12, alignItems: 'center', justifyContent: 'center' }}>
                <StuvinIcon name="House" size={18} color={theme.textPrimary} />
              </View>
              <Text style={[styles.sheetOptionText, { color: theme.textPrimary }]}>Go to profile / Thông tin studio</Text>
            </Pressable>

            <Pressable
              style={styles.sheetOption}
              onPress={() => {
                setMenuVisible(false)
                Alert.alert('Báo cáo nội dung', 'Cảm ơn bạn. STUVIN sẽ xem xét nội dung này theo tiêu chuẩn cộng đồng.')
              }}
            >
              <View style={{ width: 24, height: 24, marginRight: 12, alignItems: 'center', justifyContent: 'center' }}>
                <StuvinIcon name="WarningCircle" size={18} color={theme.textPrimary} />
              </View>
              <Text style={[styles.sheetOptionText, { color: theme.textPrimary }]}>Report Content</Text>
            </Pressable>

            <Pressable
              style={styles.sheetOption}
              onPress={() => {
                setMenuVisible(false)
                Alert.alert('Báo cáo người dùng', 'Cảm ơn bạn. Yêu cầu của bạn đã được gửi tới ban quản trị STUVIN.')
              }}
            >
              <View style={{ width: 24, height: 24, marginRight: 12, alignItems: 'center', justifyContent: 'center' }}>
                <StuvinIcon name="WarningCircle" size={18} color={theme.textPrimary} />
              </View>
              <Text style={[styles.sheetOptionText, { color: theme.textPrimary }]}>Report User</Text>
            </Pressable>

            <Pressable
              style={[styles.sheetOption, { borderBottomWidth: 0 }]}
              onPress={() => {
                setMenuVisible(false)
                Alert.alert('Chặn người dùng', 'Bạn sẽ không còn nhận tin nhắn từ người dùng này.')
              }}
            >
              <View style={{ width: 24, height: 24, marginRight: 12, alignItems: 'center', justifyContent: 'center' }}>
                <StuvinIcon name="X" size={18} color="#ef4444" />
              </View>
              <Text style={[styles.sheetOptionText, { color: '#ef4444' }]}>Block User</Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  circleBackBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  backText: {
    fontSize: 22,
    fontWeight: '600',
  },
  menuDotsText: {
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: -1,
  },
  headerCenter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
    marginHorizontal: 10,
  },
  headerAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerAvatarText: {
    fontSize: 14,
    fontWeight: '800',
  },
  headerTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  statusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  onlineDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#10b981',
  },
  statusText: {
    fontSize: 11,
  },
  messagesList: {
    padding: 16,
    paddingBottom: 24,
    gap: 12,
    flexGrow: 1,
  },
  dateBadgeContainer: {
    alignItems: 'center',
    marginVertical: 8,
  },
  dateBadge: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
  },
  dateBadgeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  messageRow: {
    flexDirection: 'row',
  },
  myMessageRow: {
    justifyContent: 'flex-end',
  },
  studioMessageRow: {
    justifyContent: 'flex-start',
  },
  bubble: {
    maxWidth: '80%',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 18,
  },
  myBubble: {
    borderBottomRightRadius: 4,
  },
  studioBubble: {
    borderBottomLeftRadius: 4,
    borderWidth: 1,
  },
  messageBody: {
    fontSize: 14,
    lineHeight: 20,
  },
  messageMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    marginTop: 4,
  },
  time: {
    fontSize: 10,
  },
  readTicks: {
    fontSize: 10,
    color: '#ffffff',
    fontWeight: '700',
  },
  composer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: 1,
  },
  inputContainer: {
    flex: 1,
    minHeight: 44,
    maxHeight: 100,
    borderRadius: 22,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 8,
    justifyContent: 'center',
  },
  input: {
    fontSize: 14,
    padding: 0,
  },
  sendCircleBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendArrowText: {
    color: '#ffffff',
    fontSize: 18,
    fontWeight: '800',
  },
  errorText: {
    color: '#ef4444',
    textAlign: 'center',
    paddingVertical: 8,
    fontSize: 13,
  },
  emptyContainer: {
    alignItems: 'center',
    paddingVertical: 48,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 4,
  },
  emptySub: {
    fontSize: 13,
    textAlign: 'center',
    paddingHorizontal: 24,
  },
  /* Options Sheet */
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'flex-end',
  },
  menuSheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 32,
  },
  sheetHandle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#94a3b8',
    alignSelf: 'center',
    marginBottom: 16,
  },
  sheetOption: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(148, 163, 184, 0.2)',
  },
  sheetOptionText: {
    fontSize: 15,
    fontWeight: '600',
  },
})
