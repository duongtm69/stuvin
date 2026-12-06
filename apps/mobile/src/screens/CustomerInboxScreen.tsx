/**
 * Customer Inbox Screen for STUVIN Mobile App
 *
 * Implements STUVIN Inbox list layout:
 * - "Inbox" bold title
 * - Conversations list with studio avatar, last message preview, time, and unread badges
 * - Floating or bottom "Nhắn tin cho studio" action
 */

import { useEffect, useState } from 'react'
import {
  View,
  Text,
  Pressable,
  ScrollView,
  RefreshControl,
  StyleSheet,
  useColorScheme,
} from 'react-native'
import { type CustomerInboxConversation } from '@stuvin/api-client'
import { mobileApiClient } from '../services/api'
import { tenantService } from '../services/tenant'
import { colors } from '../theme/tokens'
import { StuvinIcon } from '../components/StuvinIcon'
import { type AppScreen, type RouteParams } from '../navigation/routes'

export interface CustomerInboxScreenProps {
  onNavigate: (screen: AppScreen, params?: RouteParams) => void
}

export function CustomerInboxScreen({ onNavigate }: CustomerInboxScreenProps) {
  const isDarkMode = useColorScheme() === 'dark'
  const theme = isDarkMode ? colors.dark : colors.light
  const activeTenant = tenantService.getActiveTenant()

  const [conversations, setConversations] = useState<CustomerInboxConversation[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  async function loadConversations() {
    setLoading(true)
    setError(null)
    try {
      const response = await mobileApiClient.portal.customerInbox()
      if (!Array.isArray(response.conversations)) throw new Error('Invalid inbox response')
      setConversations(
        response.conversations.filter((item) =>
          !activeTenant || item.organizationId === activeTenant.id
        )
      )
    } catch (err: unknown) {
      setConversations([])
      const msg = err instanceof Error ? err.message : String(err)
      console.warn('[CustomerInboxScreen] load error:', msg)
      setError(msg)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadConversations()
  }, [activeTenant?.id])

  return (
    <View style={[styles.container, { backgroundColor: theme.bgApp }]}>
      {/* Header */}
      <View
        style={[
          styles.header,
          {
            backgroundColor: theme.bgSurface,
            borderBottomColor: theme.borderDefault,
          },
        ]}
      >
        <Text style={[styles.headerTitle, { color: theme.textPrimary }]}>Inbox</Text>
        <Text style={[styles.subTitle, { color: theme.textSecondary }]}>
          {activeTenant?.name || 'STUVIN Studio'}
        </Text>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={loading}
            onRefresh={loadConversations}
            tintColor={theme.primary}
          />
        }
      >
        {error && <Text style={styles.errorText}>{error}</Text>}

        {!loading && !error && conversations.length === 0 && (
          <View style={styles.emptyContainer}>
            <View style={{ marginBottom: 12 }}>
              <StuvinIcon name="ChatCircleDots" size={40} color={theme.primary} />
            </View>
            <Text style={[styles.emptyTitle, { color: theme.textPrimary }]}>
              Chưa có cuộc trò chuyện nào
            </Text>
            <Text style={[styles.emptySub, { color: theme.textSecondary }]}>
              Tất cả tin nhắn giữa bạn và studio sẽ hiển thị tại đây
            </Text>
          </View>
        )}

        {conversations.map((conversation) => {
          const initials = (conversation.studioName || 'ST')
            .split(' ')
            .map((w) => w[0])
            .filter(Boolean)
            .slice(0, 2)
            .join('')
            .toUpperCase()

          return (
            <Pressable
              key={conversation.id}
              onPress={() =>
                onNavigate('ConversationDetail', {
                  conversationId: conversation.id,
                  organizationId: conversation.organizationId,
                })
              }
              style={[
                styles.card,
                {
                  backgroundColor: theme.bgSurfaceElevated,
                  borderColor: theme.borderDefault,
                },
              ]}
              accessibilityRole="button"
              accessibilityLabel={`Cuộc trò chuyện với ${conversation.studioName}`}
            >
              <View style={[styles.avatarCircle, { backgroundColor: theme.primaryLight }]}>
                <Text style={[styles.avatarText, { color: theme.primary }]}>{initials}</Text>
              </View>

              <View style={{ flex: 1 }}>
                <View style={styles.cardHeading}>
                  <Text
                    style={[styles.studioName, { color: theme.textPrimary }]}
                    numberOfLines={1}
                  >
                    {conversation.studioName}
                  </Text>
                  <Text style={[styles.time, { color: theme.textMuted }]}>
                    {conversation.lastMessage?.sentAt
                      ? new Date(conversation.lastMessage.sentAt).toLocaleDateString('vi-VN', {
                          day: '2-digit',
                          month: '2-digit',
                        })
                      : ''}
                  </Text>
                </View>

                <View style={styles.snippetRow}>
                  <Text
                    style={[styles.preview, { color: theme.textSecondary }]}
                    numberOfLines={1}
                  >
                    {conversation.lastMessage?.body || 'Chưa có tin nhắn'}
                  </Text>
                  {conversation.unreadCount > 0 && (
                    <View style={styles.unreadBadge}>
                      <Text style={styles.unreadText}>{conversation.unreadCount}</Text>
                    </View>
                  )}
                </View>
              </View>
            </Pressable>
          )
        })}

        {activeTenant && (
          <Pressable
            onPress={() => onNavigate('ConversationDetail', { organizationId: activeTenant.id })}
            style={[
              styles.newButton,
              { backgroundColor: isDarkMode ? theme.primary : '#0f172a' },
            ]}
            accessibilityRole="button"
            accessibilityLabel="Nhắn tin cho studio"
          >
            <Text style={styles.newButtonText}>+ Nhắn tin cho studio</Text>
          </Pressable>
        )}
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    paddingTop: 14,
    paddingHorizontal: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  headerTitle: {
    fontSize: 28,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  subTitle: {
    fontSize: 13,
    marginTop: 2,
  },
  content: {
    padding: 16,
    paddingBottom: 48,
    gap: 12,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
  },
  avatarCircle: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  avatarText: {
    fontSize: 16,
    fontWeight: '800',
  },
  cardHeading: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  studioName: {
    fontSize: 15,
    fontWeight: '700',
    flex: 1,
    marginRight: 8,
  },
  snippetRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  preview: {
    fontSize: 13,
    flex: 1,
  },
  time: {
    fontSize: 11,
  },
  unreadBadge: {
    backgroundColor: '#ef4444',
    borderRadius: 10,
    paddingHorizontal: 7,
    paddingVertical: 2,
    marginLeft: 8,
  },
  unreadText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '700',
  },
  newButton: {
    borderRadius: 24,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 10,
  },
  newButtonText: {
    color: '#ffffff',
    fontWeight: '700',
    fontSize: 15,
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
})
