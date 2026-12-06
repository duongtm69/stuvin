/**
 * Tenant Switch Screen for STUVIN Mobile App
 *
 * Implements STUVIN 'Select a host' bottom sheet / modal style:
 * - Top drag handle indicator
 * - "Select a host" bold title
 * - Host cards with circle avatars, names, active checkmark
 * - Cancel / Dismiss action
 */

import {
  View,
  Text,
  FlatList,
  Pressable,
  StyleSheet,
  useColorScheme,
} from 'react-native'
import { tenantService } from '../services/tenant'
import { authService, type OrganizationMembership } from '../services/auth'
import { colors } from '../theme/tokens'

export interface TenantSwitchScreenProps {
  onSwitched?: ((tenantId: string) => void) | undefined
  onCancel?: (() => void) | undefined
}

export function TenantSwitchScreen({ onSwitched, onCancel }: TenantSwitchScreenProps) {
  const isDarkMode = useColorScheme() === 'dark'
  const theme = isDarkMode ? colors.dark : colors.light
  const activeTenantId = authService.getActiveTenantId()
  const memberships = tenantService.getPermittedTenants()

  async function handleSelect(org: OrganizationMembership) {
    await tenantService.switchTenant(org.id)
    onSwitched?.(org.id)
  }

  return (
    <View style={[styles.container, { backgroundColor: theme.bgApp }]}>
      {/* Top Handle for Modal Sheet Feel */}
      <View style={styles.sheetHandleContainer}>
        <View style={styles.sheetHandle} />
      </View>

      <View style={styles.header}>
        <Text style={[styles.title, { color: theme.textPrimary }]}>
          Select a host
        </Text>
        <Text style={[styles.subtitle, { color: theme.textSecondary }]}>
          Chọn không gian studio bạn muốn truy cập và đặt lịch:
        </Text>
      </View>

      <FlatList
        data={memberships}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        renderItem={({ item }) => {
          const isActive = item.id === activeTenantId
          const initials = item.name
            .split(' ')
            .map((w) => w[0])
            .filter(Boolean)
            .slice(0, 2)
            .join('')
            .toUpperCase()

          return (
            <Pressable
              onPress={() => void handleSelect(item)}
              style={({ pressed }) => [
                styles.itemCard,
                {
                  backgroundColor: theme.bgSurfaceElevated,
                  borderColor: isActive ? theme.primary : theme.borderDefault,
                  borderWidth: isActive ? 2 : 1,
                  opacity: pressed ? 0.85 : 1,
                },
              ]}
              accessibilityRole="button"
              accessibilityLabel={item.name}
            >
              <View
                style={[
                  styles.avatarCircle,
                  {
                    backgroundColor: isActive ? theme.primaryLight : theme.bgSurfaceMuted,
                    borderColor: isActive ? theme.primary : theme.borderDefault,
                  },
                ]}
              >
                <Text
                  style={[
                    styles.avatarText,
                    { color: isActive ? theme.primary : theme.textPrimary },
                  ]}
                >
                  {initials || 'ST'}
                </Text>
              </View>

              <View style={styles.itemInfo}>
                <Text
                  style={[
                    styles.itemName,
                    { color: theme.textPrimary, fontWeight: isActive ? '800' : '600' },
                  ]}
                  numberOfLines={1}
                >
                  {item.name}
                </Text>
                <Text style={[styles.itemRole, { color: theme.textSecondary }]}>
                  {item.role === 'MEMBER' ? 'Hội viên chính thức' : item.role}
                </Text>
              </View>

              {isActive ? (
                <View style={[styles.activeBadge, { backgroundColor: theme.primary }]}>
                  <Text style={styles.activeText}>✓ Active</Text>
                </View>
              ) : (
                <Text style={[styles.chevron, { color: theme.textMuted }]}>›</Text>
              )}
            </Pressable>
          )
        }}
      />

      {onCancel && (
        <View style={[styles.bottomBar, { borderTopColor: theme.borderDefault, backgroundColor: theme.bgSurface }]}>
          <Pressable
            onPress={onCancel}
            style={[styles.cancelBtn, { borderColor: theme.borderStrong }]}
            accessibilityRole="button"
            accessibilityLabel="Đóng chọn studio"
          >
            <Text style={[styles.cancelText, { color: theme.textPrimary }]}>Đóng</Text>
          </Pressable>
        </View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  sheetHandleContainer: {
    alignItems: 'center',
    paddingTop: 12,
    paddingBottom: 4,
  },
  sheetHandle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#94a3b8',
  },
  header: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 16,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  subtitle: {
    fontSize: 13,
    marginTop: 4,
  },
  listContent: {
    paddingHorizontal: 16,
    paddingBottom: 40,
    gap: 10,
  },
  itemCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 14,
    borderRadius: 16,
  },
  avatarCircle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  avatarText: {
    fontSize: 15,
    fontWeight: '800',
  },
  itemInfo: {
    flex: 1,
  },
  itemName: {
    fontSize: 15,
    marginBottom: 2,
  },
  itemRole: {
    fontSize: 12,
  },
  activeBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 12,
  },
  activeText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '700',
  },
  chevron: {
    fontSize: 22,
    fontWeight: '600',
  },
  bottomBar: {
    padding: 16,
    borderTopWidth: 1,
  },
  cancelBtn: {
    paddingVertical: 14,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: {
    fontSize: 15,
    fontWeight: '700',
  },
})
