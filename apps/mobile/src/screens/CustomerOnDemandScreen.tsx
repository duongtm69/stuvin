import { useEffect, useState } from 'react'
import {
  View,
  Text,
  FlatList,
  Pressable,
  StyleSheet,
  useColorScheme,
} from 'react-native'
import { mobileApiClient } from '../services/api'
import { LoadingView } from '../components/LoadingView'
import { ErrorView } from '../components/ErrorView'
import { StuvinIcon } from '../components/StuvinIcon'
import { type MediaCollection } from '@stuvin/api-client'

export interface CustomerOnDemandScreenProps {
  onSelectCollection?: ((collectionId: string) => void) | undefined
}

export function CustomerOnDemandScreen({ onSelectCollection }: CustomerOnDemandScreenProps) {
  const isDarkMode = useColorScheme() === 'dark'
  const [loading, setLoading] = useState<boolean>(true)
  const [error, setError] = useState<string | null>(null)
  const [collections, setCollections] = useState<MediaCollection[]>([])

  async function loadCollections() {
    setLoading(true)
    setError(null)
    try {
      const res = await mobileApiClient.portal.mediaCollections()
      setCollections(res.data)
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Không thể tải thư viện video theo yêu cầu')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadCollections()
  }, [])

  if (loading) return <LoadingView message="Đang tải thư viện video..." />
  if (error && collections.length === 0) return <ErrorView error={error} onRetry={loadCollections} />

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: isDarkMode ? '#0f172a' : '#f8fafc' },
      ]}
    >
      <FlatList
        data={collections}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <View
            style={[
              styles.emptyCard,
              {
                backgroundColor: isDarkMode ? '#1e293b' : '#ffffff',
                borderColor: isDarkMode ? '#334155' : '#e2e8f0',
              },
            ]}
          >
            <Text
              style={[
                styles.emptyText,
                { color: isDarkMode ? '#94a3b8' : '#64748b' },
              ]}
            >
              Chưa có bộ sưu tập video nào được phát hành.
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => onSelectCollection?.(item.id)}
            style={({ pressed }) => [
              styles.card,
              {
                backgroundColor: isDarkMode ? '#1e293b' : '#ffffff',
                borderColor: isDarkMode ? '#334155' : '#e2e8f0',
                opacity: pressed ? 0.9 : 1,
              },
            ]}
          >
            <View style={styles.thumbnailPlaceholder}>
              <StuvinIcon name="Play" size={24} color="#4f46e5" />
            </View>

            <View style={styles.cardInfo}>
              <Text
                style={[
                  styles.title,
                  { color: isDarkMode ? '#f8fafc' : '#0f172a' },
                ]}
                numberOfLines={2}
              >
                {item.title}
              </Text>
              {item.description && (
                <Text
                  style={[
                    styles.description,
                    { color: isDarkMode ? '#94a3b8' : '#64748b' },
                  ]}
                  numberOfLines={2}
                >
                  {item.description}
                </Text>
              )}
              <Text
                style={[
                  styles.metaText,
                  { color: isDarkMode ? '#818cf8' : '#4f46e5' },
                ]}
              >
                {item.itemsCount ?? 0} video trong bộ sưu tập
              </Text>
            </View>
          </Pressable>
        )}
      />
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  listContent: {
    padding: 16,
    gap: 14,
  },
  card: {
    borderRadius: 12,
    borderWidth: 1,
    overflow: 'hidden',
  },
  thumbnailPlaceholder: {
    height: 140,
    backgroundColor: '#0f172a',
    alignItems: 'center',
    justifyContent: 'center',
  },
  playIcon: {
    fontSize: 40,
  },
  cardInfo: {
    padding: 14,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 4,
  },
  description: {
    fontSize: 13,
    lineHeight: 18,
    marginBottom: 8,
  },
  metaText: {
    fontSize: 12,
    fontWeight: '600',
  },
  emptyCard: {
    padding: 24,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 14,
  },
})
