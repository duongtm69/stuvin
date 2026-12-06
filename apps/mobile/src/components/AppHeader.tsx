import {
  View,
  Text,
  StyleSheet,
  Pressable,
  useColorScheme,
} from 'react-native'
import { tenantService } from '../services/tenant'

export interface AppHeaderProps {
  title: string
  subtitle?: string | undefined
  onSwitchTenant?: (() => void) | undefined
  showBack?: boolean | undefined
  onBack?: (() => void) | undefined
}

export function AppHeader({ title, subtitle, onSwitchTenant, showBack, onBack }: AppHeaderProps) {
  const isDarkMode = useColorScheme() === 'dark'
  const activeTenant = tenantService.getActiveTenant()
  const permittedCount = tenantService.getPermittedTenants().length

  return (
    <View
      style={[
        styles.header,
        {
          backgroundColor: isDarkMode ? '#1e293b' : '#ffffff',
          borderBottomColor: isDarkMode ? '#334155' : '#e2e8f0',
        },
      ]}
    >
      <View style={styles.titleContainer}>
        {showBack && (
          <Pressable onPress={onBack} style={styles.backButton}>
            <Text style={[styles.backText, { color: isDarkMode ? '#818cf8' : '#4f46e5' }]}>
              ←
            </Text>
          </Pressable>
        )}
        <Text
          style={[
            styles.title,
            { color: isDarkMode ? '#f8fafc' : '#0f172a' },
          ]}
        >
          {title}
        </Text>
        {subtitle !== undefined && (
          <Text
            style={[
              styles.subtitle,
              { color: isDarkMode ? '#94a3b8' : '#64748b' },
            ]}
          >
            {subtitle}
          </Text>
        )}
      </View>

      {activeTenant && (
        <Pressable
          onPress={onSwitchTenant}
          disabled={!onSwitchTenant || permittedCount <= 1}
          style={({ pressed }) => [
            styles.tenantBadge,
            {
              backgroundColor: isDarkMode ? '#334155' : '#f1f5f9',
              opacity: pressed ? 0.7 : 1,
            },
          ]}
        >
          <Text
            style={[
              styles.tenantText,
              { color: isDarkMode ? '#818cf8' : '#4f46e5' },
            ]}
            numberOfLines={1}
          >
            {activeTenant.name}
          </Text>
          {permittedCount > 1 && (
            <Text style={styles.switchIndicator}> ▾</Text>
          )}
        </Pressable>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  header: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
  },
  titleContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  backButton: {
    paddingRight: 8,
    paddingVertical: 4,
  },
  backText: {
    fontSize: 22,
    fontWeight: '700',
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 13,
    marginTop: 2,
  },
  tenantBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    maxWidth: 150,
  },
  tenantText: {
    fontSize: 12,
    fontWeight: '600',
  },
  switchIndicator: {
    fontSize: 10,
    color: '#94a3b8',
  },
})
