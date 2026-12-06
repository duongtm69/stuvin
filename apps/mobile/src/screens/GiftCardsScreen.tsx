/**
 * Gift Cards Screen for STUVIN Mobile App
 *
 * Purchase digital gift cards and verify gift card balances.
 */

import { useEffect, useState } from 'react'
import {
  View,
  Text,
  TextInput,
  Pressable,
  ScrollView,
  ActivityIndicator,
  StyleSheet,
  useColorScheme,
} from 'react-native'
import { mobileApiClient } from '../services/api'
import { tenantService } from '../services/tenant'
import { type AppScreen, type RouteParams } from '../navigation/routes'

export interface GiftCardsScreenProps {
  onNavigate: (screen: AppScreen, params?: RouteParams) => void
  onBack?: () => void
}

interface GiftCardInfo {
  code: string
  balance: number
  currency: string
  status: string
  expiresAt: string | null
}

interface GiftCardTier {
  id: string
  name: string
  amount: number
  currency: string
  description: string | null
}

export function GiftCardsScreen({ onNavigate, onBack }: GiftCardsScreenProps) {
  const isDarkMode = useColorScheme() === 'dark'
  const activeTenant = tenantService.getActiveTenant()

  const [inputCode, setInputCode] = useState<string>('')
  const [checking, setChecking] = useState<boolean>(false)
  const [cardResult, setCardResult] = useState<GiftCardInfo | null>(null)
  const [checkError, setCheckError] = useState<string | null>(null)
  const [giftCardTiers, setGiftCardTiers] = useState<GiftCardTier[]>([])
  const [catalogError, setCatalogError] = useState<string | null>(null)

  useEffect(() => {
    let mounted = true
    void mobileApiClient.portal.getGiftCards().then((res) => {
      if (mounted) setGiftCardTiers(Array.isArray(res.giftCardTiers) ? res.giftCardTiers : [])
    }).catch(() => {
      if (mounted) setCatalogError('Không thể tải thẻ quà tặng. Vui lòng thử lại sau.')
    })
    return () => { mounted = false }
  }, [])

  async function handleCheckBalance() {
    if (!inputCode.trim()) {
      setCheckError('Vui lòng nhập mã thẻ quà tặng')
      return
    }

    setChecking(true)
    setCheckError(null)
    setCardResult(null)

    try {
      const res = await mobileApiClient.portal.getGiftCards(inputCode.trim().toUpperCase())
      if (res?.giftCard) {
        setCardResult({
          code: res.giftCard.code,
          balance: res.giftCard.balance,
          currency: res.giftCard.currency,
          status: res.giftCard.status,
          expiresAt: res.giftCard.expiresAt,
        })
      } else {
        setCheckError('Mã thẻ quà tặng không tồn tại hoặc đã hết hạn sử dụng.')
      }
    } catch {
      setCheckError('Không thể kiểm tra số dư lúc này. Vui lòng thử lại.')
    } finally {
      setChecking(false)
    }
  }

  function handleBuyGiftCard(_tier: GiftCardTier) {
    onNavigate('CustomerInbox')
  }

  return (
    <ScrollView
      style={[
        styles.container,
        { backgroundColor: isDarkMode ? '#0f172a' : '#f8fafc' },
      ]}
      contentContainerStyle={styles.content}
    >
      {/* Header */}
      <View style={styles.header}>
        {onBack && (
          <Pressable onPress={onBack} style={styles.backBtn}>
            <Text style={[styles.backText, { color: isDarkMode ? '#f8fafc' : '#0f172a' }]}>
              ❮ Quay lại
            </Text>
          </Pressable>
        )}
        <Text style={[styles.headerTitle, { color: isDarkMode ? '#f8fafc' : '#0f172a' }]}>
          Thẻ Quà Tặng (Gift Cards)
        </Text>
      </View>

      {/* Balance Check Card */}
      <View
        style={[
          styles.checkCard,
          {
            backgroundColor: isDarkMode ? '#1e293b' : '#ffffff',
            borderColor: isDarkMode ? '#334155' : '#e2e8f0',
          },
        ]}
      >
        <Text style={[styles.checkTitle, { color: isDarkMode ? '#f8fafc' : '#0f172a' }]}>
          Tra Cứu Số Dư Thẻ Quà Tặng
        </Text>
        <Text style={[styles.checkSub, { color: isDarkMode ? '#94a3b8' : '#64748b' }]}>
          Nhập mã quà tặng gồm 12 ký tự in trên voucher hoặc email của bạn
        </Text>

        <View style={styles.inputRow}>
          <TextInput
            value={inputCode}
            onChangeText={(text) => {
              setInputCode(text)
              setCheckError(null)
            }}
            placeholder="Nhập mã thẻ (VD: GIFT-XXXX)"
            placeholderTextColor="#94a3b8"
            autoCapitalize="characters"
            style={[
              styles.input,
              {
                backgroundColor: isDarkMode ? '#0f172a' : '#f8fafc',
                borderColor: isDarkMode ? '#475569' : '#cbd5e1',
                color: isDarkMode ? '#f8fafc' : '#0f172a',
              },
            ]}
          />
          <Pressable
            onPress={handleCheckBalance}
            disabled={checking}
            style={[styles.checkBtn, { opacity: checking ? 0.7 : 1 }]}
          >
            {checking ? (
              <ActivityIndicator color="#ffffff" size="small" />
            ) : (
              <Text style={styles.checkBtnText}>Kiểm tra</Text>
            )}
          </Pressable>
        </View>

        {checkError && <Text style={styles.errorText}>{checkError}</Text>}

        {cardResult && (
          <View
            style={[
              styles.resultBox,
              {
                backgroundColor: isDarkMode ? '#0f172a' : '#f0fdf4',
                borderColor: '#86efac',
              },
            ]}
          >
            <View style={styles.resultHeader}>
              <Text style={[styles.resultCode, { color: isDarkMode ? '#f8fafc' : '#0f172a' }]}>
                {cardResult.code}
              </Text>
              <View style={styles.activePill}>
                <Text style={styles.activePillText}>{cardResult.status === 'ACTIVE' ? '✓ Khả dụng' : cardResult.status}</Text>
              </View>
            </View>

            <Text style={styles.resultBalance}>
              {cardResult.balance.toLocaleString('vi-VN')} {cardResult.currency}
            </Text>

            <Text style={[styles.resultExpiry, { color: isDarkMode ? '#94a3b8' : '#64748b' }]}>
              Hạn dùng: {cardResult.expiresAt ? new Date(cardResult.expiresAt).toLocaleDateString('vi-VN') : 'Không giới hạn'} tại {activeTenant?.name || 'Studio'}
            </Text>
          </View>
        )}
      </View>

      {/* Buy Gift Cards Section */}
      <Text style={[styles.sectionTitle, { color: isDarkMode ? '#f8fafc' : '#0f172a' }]}>
        Mua Thẻ Quà Tặng Mới
      </Text>

      {catalogError && <Text style={styles.errorText}>{catalogError}</Text>}
      {!catalogError && giftCardTiers.length === 0 && (
        <Text style={styles.emptyText}>Studio hiện chưa bán thẻ quà tặng.</Text>
      )}

      {giftCardTiers.map((tier) => (
        <View
          key={tier.id}
          style={[
            styles.tierCard,
            {
              backgroundColor: isDarkMode ? '#1e293b' : '#ffffff',
              borderColor: isDarkMode ? '#334155' : '#e2e8f0',
            },
          ]}
        >
          <View style={styles.tierTop}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.tierName, { color: isDarkMode ? '#f8fafc' : '#0f172a' }]}>
                {tier.name}
              </Text>
              <Text style={[styles.tierDesc, { color: isDarkMode ? '#94a3b8' : '#64748b' }]}>
                {tier.description}
              </Text>
            </View>
            <Text style={styles.tierPrice}>
              {tier.amount.toLocaleString('vi-VN')} {tier.currency}
            </Text>
          </View>

          <Pressable
            onPress={() => handleBuyGiftCard(tier)}
            style={styles.buyBtn}
          >
            <Text style={styles.buyBtnText}>Liên hệ studio để mua ❯</Text>
          </Pressable>
        </View>
      ))}
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    padding: 16,
    paddingBottom: 40,
  },
  header: {
    marginBottom: 16,
  },
  backBtn: {
    marginBottom: 8,
  },
  backText: {
    fontSize: 14,
    fontWeight: '600',
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: '800',
  },
  checkCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    marginBottom: 24,
  },
  checkTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 4,
  },
  checkSub: {
    fontSize: 12,
    marginBottom: 14,
    lineHeight: 16,
  },
  inputRow: {
    flexDirection: 'row',
    gap: 8,
  },
  input: {
    flex: 1,
    height: 44,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    fontSize: 14,
    fontWeight: '600',
    letterSpacing: 0.5,
  },
  checkBtn: {
    backgroundColor: '#4f46e5',
    paddingHorizontal: 16,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  errorText: {
    color: '#ef4444',
    fontSize: 12,
    marginTop: 8,
  },
  emptyText: {
    color: '#64748b',
    fontSize: 13,
    marginBottom: 12,
  },
  resultBox: {
    marginTop: 14,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
  },
  resultHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  resultCode: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: 1,
  },
  activePill: {
    backgroundColor: '#dcfce7',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  activePillText: {
    color: '#15803d',
    fontSize: 11,
    fontWeight: '700',
  },
  resultBalance: {
    fontSize: 22,
    fontWeight: '900',
    color: '#16a34a',
    marginBottom: 4,
  },
  resultExpiry: {
    fontSize: 11,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 12,
  },
  tierCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    marginBottom: 12,
  },
  tierTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: 10,
    marginBottom: 12,
  },
  tierName: {
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 4,
  },
  tierDesc: {
    fontSize: 12,
    lineHeight: 16,
  },
  tierPrice: {
    fontSize: 15,
    fontWeight: '800',
    color: '#4f46e5',
  },
  buyBtn: {
    backgroundColor: '#4f46e5',
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  buyBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
})
