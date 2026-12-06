import {
  View,
  Text,
  ActivityIndicator,
  StyleSheet,
  useColorScheme,
} from 'react-native'

export interface LoadingViewProps {
  message?: string | undefined
}

export function LoadingView({ message = 'Đang tải dữ liệu...' }: LoadingViewProps) {
  const isDarkMode = useColorScheme() === 'dark'

  return (
    <View style={styles.container}>
      <ActivityIndicator size="large" color="#4f46e5" />
      <Text
        style={[
          styles.text,
          { color: isDarkMode ? '#94a3b8' : '#64748b' },
        ]}
      >
        {message}
      </Text>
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
  text: {
    marginTop: 12,
    fontSize: 14,
  },
})
