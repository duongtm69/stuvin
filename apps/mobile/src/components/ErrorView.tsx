import {
  View,
  Text,
  Pressable,
  StyleSheet,
  useColorScheme,
} from 'react-native'
import { StuvinIcon } from './StuvinIcon'

export interface ErrorViewProps {
  error: string
  onRetry?: (() => void) | undefined
}

export function ErrorView({ error, onRetry }: ErrorViewProps) {
  const isDarkMode = useColorScheme() === 'dark'

  return (
    <View style={styles.container}>
      <View style={{ marginBottom: 12 }}>
        <StuvinIcon name="WarningCircle" size={40} color="#ef4444" />
      </View>
      <Text
        style={[
          styles.errorText,
          { color: isDarkMode ? '#f8fafc' : '#0f172a' },
        ]}
      >
        {error}
      </Text>
      {onRetry && (
        <Pressable
          onPress={onRetry}
          style={({ pressed }) => [
            styles.retryButton,
            { opacity: pressed ? 0.8 : 1 },
          ]}
        >
          <Text style={styles.retryText}>Thử lại</Text>
        </Pressable>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  errorText: {
    fontSize: 15,
    textAlign: 'center',
    marginBottom: 16,
    lineHeight: 22,
  },
  retryButton: {
    backgroundColor: '#4f46e5',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
    minHeight: 44,
    minWidth: 100,
    alignItems: 'center',
    justifyContent: 'center',
  },
  retryText: {
    color: '#ffffff',
    fontWeight: '600',
    fontSize: 14,
  },
})
