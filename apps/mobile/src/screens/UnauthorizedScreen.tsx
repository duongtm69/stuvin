import {
  View,
  Text,
  Pressable,
  StyleSheet,
  useColorScheme,
} from 'react-native'
import { StuvinIcon } from '../components/StuvinIcon'

export interface UnauthorizedScreenProps {
  onGoHome?: (() => void) | undefined
}

export function UnauthorizedScreen({ onGoHome }: UnauthorizedScreenProps) {
  const isDarkMode = useColorScheme() === 'dark'

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: isDarkMode ? '#0f172a' : '#f8fafc' },
      ]}
    >
      <View style={{ marginBottom: 16 }}>
        <StuvinIcon name="Lock" size={56} color="#4f46e5" />
      </View>
      <Text
        style={[
          styles.title,
          { color: isDarkMode ? '#f8fafc' : '#0f172a' },
        ]}
      >
        Không có quyền truy cập
      </Text>
      <Text
        style={[
          styles.description,
          { color: isDarkMode ? '#94a3b8' : '#64748b' },
        ]}
      >
        Bạn không có thẩm quyền hoặc tính năng này hiện không được kích hoạt cho tài khoản của bạn.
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
