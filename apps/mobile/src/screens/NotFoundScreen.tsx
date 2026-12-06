import {
  View,
  Text,
  Pressable,
  StyleSheet,
  useColorScheme,
} from 'react-native'
import { StuvinIcon } from '../components/StuvinIcon'

export interface NotFoundScreenProps {
  onGoHome?: (() => void) | undefined
}

export function NotFoundScreen({ onGoHome }: NotFoundScreenProps) {
  const isDarkMode = useColorScheme() === 'dark'

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: isDarkMode ? '#0f172a' : '#f8fafc' },
      ]}
    >
      <View style={{ marginBottom: 16 }}>
        <StuvinIcon name="MagnifyingGlass" size={56} color="#4f46e5" />
      </View>
      <Text
        style={[
          styles.title,
          { color: isDarkMode ? '#f8fafc' : '#0f172a' },
        ]}
      >
        Không tìm thấy trang (404)
      </Text>
      <Text
        style={[
          styles.description,
          { color: isDarkMode ? '#94a3b8' : '#64748b' },
        ]}
      >
        Liên kết bạn yêu cầu không tồn tại hoặc đã bị gỡ bỏ.
      </Text>

      {onGoHome && (
        <Pressable
          onPress={onGoHome}
          style={({ pressed }) => [
            styles.button,
            { opacity: pressed ? 0.8 : 1 },
          ]}
        >
          <Text style={styles.buttonText}>Quay về trang chủ</Text>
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
  icon: {
    fontSize: 56,
    marginBottom: 16,
  },
  title: {
    fontSize: 20,
    fontWeight: '800',
    marginBottom: 8,
    textAlign: 'center',
  },
  description: {
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 24,
  },
  button: {
    backgroundColor: '#4f46e5',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 8,
    minHeight: 44,
    justifyContent: 'center',
  },
  buttonText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
})
