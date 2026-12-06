/**
 * Memberships Management & Purchase Screen for STUVIN Mobile App
 *
 * View active passes, freeze/unfreeze lifecycle, auto-renew toggling,
 * membership upgrades, and purchase packages via server-authoritative checkout.
 */

import { useEffect, useState } from 'react'
import {
  View,
  Text,
  Pressable,
  ScrollView,
  RefreshControl,
  ActivityIndicator,
  Alert,
  StyleSheet,
  useColorScheme,
} from 'react-native'
import { mobileApiClient } from '../services/api'
import { SegmentedControl } from '../components/SegmentedControl'
import { StuvinIcon } from '../components/StuvinIcon'
import { type AppScreen, type RouteParams } from '../navigation/routes'

export interface MembershipsScreenProps {
  onNavigate: (screen: AppScreen, params?: RouteParams) => void
  onBack?: () => void
}

interface ActiveEntitlement {
  id: string
  name: string
  status: string
  remainingCredits: number | null
  totalCredits: number | null
  expiresAt: string | null
  autoRenew: boolean
  frozenUntil?: string | null
}

interface CatalogTier {
  id: string
  name: string
  category: 'PACK' | 'SUBSCRIPTION'
  price: number
  currency: string
  credits: number | null
  intervalUnit: string | null
  intervalCount: number | null
  description: string | null
}

interface MembershipResponseItem {
  id: string
  name: string
  status: string
  remainingCredits: number | null
  initialCredits: number | null
  endDate: string | null
  autoRenew: boolean
  frozenUntil?: string | null
}

interface CatalogResponseItem {
  id: string
  name: string
  type: string
  price: number
  currency: string
  creditsPerPeriod: number | null
  intervalUnit: string | null
  intervalCount: number | null
  description: string | null
}

export function MembershipsScreen({ onNavigate, onBack }: MembershipsScreenProps) {
  const isDarkMode = useColorScheme() === 'dark'
  const [activeTab, setActiveTab] = useState<'my' | 'packages'>('my')
  const [loading, setLoading] = useState<boolean>(true)
  const [actionInProgress, setActionInProgress] = useState<string | null>(null)

  const [myMemberships, setMyMemberships] = useState<ActiveEntitlement[]>([])
  const [catalog, setCatalog] = useState<CatalogTier[]>([])
  const [loadError, setLoadError] = useState<string | null>(null)

  async function loadData() {
    setLoading(true)
    setLoadError(null)
    try {
      const res = await mobileApiClient.portal.memberships()
      if (!Array.isArray(res.activeMemberships) || !Array.isArray(res.catalog)) {
        throw new Error('Invalid membership response')
      }
      setMyMemberships((res.activeMemberships as MembershipResponseItem[]).map((m) => ({
          id: m.id,
          name: m.name,
          status: m.status,
          remainingCredits: m.remainingCredits,
          totalCredits: m.initialCredits,
          expiresAt: m.endDate,
          autoRenew: m.autoRenew,
          frozenUntil: m.frozenUntil ?? null,
      })))
      setCatalog((res.catalog as CatalogResponseItem[]).map((item) => ({
        id: item.id,
        name: item.name,
        category: item.type === 'CREDIT_PACK' ? 'PACK' : 'SUBSCRIPTION',
        price: item.price,
        currency: item.currency,
        credits: item.creditsPerPeriod,
        intervalUnit: item.intervalUnit,
        intervalCount: item.intervalCount,
        description: item.description,
      })))
    } catch {
      setMyMemberships([])
      setCatalog([])
      setLoadError('Không thể tải gói hội viên. Vui lòng thử lại.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadData()
  }, [])

  async function handleFreezeToggle(item: ActiveEntitlement) {
    if (item.status === 'FROZEN') {
      // Unfreeze
      setActionInProgress(item.id)
      try {
        await mobileApiClient.portal.freezeMembership({
          entitlementId: item.id,
          durationDays: 0,
        })
        setMyMemberships((prev) =>
          prev.map((m) => (m.id === item.id ? { ...m, status: 'ACTIVE', frozenUntil: null } : m)),
        )
        Alert.alert('Đã Mở Lại Thẻ!', 'Thẻ tập của bạn đã được kích hoạt lại bình thường.')
      } catch {
        Alert.alert('Không thể mở lại thẻ', 'Vui lòng thử lại hoặc liên hệ studio.')
      } finally {
        setActionInProgress(null)
      }
    } else {
      // Freeze confirmation
      Alert.alert(
        'Tạm Dừng Thẻ Tập',
        'Chọn thời gian tạm dừng thẻ tập của bạn (hạn sử dụng sẽ được gia hạn tương ứng):',
        [
          { text: 'Hủy', style: 'cancel' },
          {
            text: 'Tạm Dừng 14 Ngày',
            onPress: async () => {
              setActionInProgress(item.id)
              try {
                await mobileApiClient.portal.freezeMembership({
                  entitlementId: item.id,
                  durationDays: 14,
                  reason: 'Customer travel/break',
                })
                setMyMemberships((prev) =>
                  prev.map((m) => (m.id === item.id ? { ...m, status: 'FROZEN' } : m)),
                )
                Alert.alert('Thành Công', 'Đã tạm dừng thẻ tập 14 ngày.')
              } catch {
                Alert.alert('Không thể tạm dừng thẻ', 'Vui lòng thử lại hoặc liên hệ studio.')
              } finally {
                setActionInProgress(null)
              }
            },
          },
        ],
      )
    }
  }

  async function handleToggleAutoRenew(item: ActiveEntitlement) {
    const nextVal = !item.autoRenew
    setActionInProgress(item.id)
    try {
      await mobileApiClient.portal.toggleAutoRenew({
        entitlementId: item.id,
        autoRenew: nextVal,
      })
      setMyMemberships((prev) =>
        prev.map((m) => (m.id === item.id ? { ...m, autoRenew: nextVal } : m)),
      )
      Alert.alert(
        'Cập Nhật Tự Động Gia Hạn',
        nextVal
          ? 'Đã bật tự động gia hạn khi hết buổi tập.'
          : 'Đã tắt tự động gia hạn.',
      )
    } catch {
      Alert.alert('Không thể cập nhật', 'Vui lòng thử lại hoặc liên hệ studio.')
    } finally {
      setActionInProgress(null)
    }
  }

  function handleBuyOffering(offering: CatalogTier) {
    onNavigate('PaymentCheckout', {
      offeringId: offering.id,
      amount: offering.price,
      purpose: `Mua ${offering.name}`,
      serviceName: offering.name,
    })
  }

  const filteredCatalog = catalog

  return (
    <View style={[styles.container, { backgroundColor: isDarkMode ? '#0f172a' : '#f8fafc' }]}>
      {/* Header */}
      <View
        style={[
          styles.header,
          {
            backgroundColor: isDarkMode ? '#1e293b' : '#ffffff',
            borderBottomColor: isDarkMode ? '#334155' : '#e2e8f0',
          },
        ]}
      >
        <View style={styles.headerRow}>
          {onBack && (
            <Pressable onPress={onBack} style={styles.backBtn}>
              <Text style={styles.backText}>❮</Text>
            </Pressable>
          )}
          <Text style={[styles.headerTitle, { color: isDarkMode ? '#f8fafc' : '#0f172a' }]}>
            Gói Tập & Hội Viên
          </Text>
        </View>
      </View>

      {/* Segmented Control */}
      <SegmentedControl<'my' | 'packages'>
        options={[
          { id: 'my', label: 'Thẻ của tôi', badge: myMemberships.length },
          { id: 'packages', label: 'Bảng giá gói' },
        ]}
        selectedId={activeTab}
        onSelect={setActiveTab}
      />

      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={loadData} />}
      >
        {loadError && <Text style={styles.emptyText}>{loadError}</Text>}
        {activeTab === 'my' && (
          <View>
            {myMemberships.map((item) => {
              const isFrozen = item.status === 'FROZEN'
              const isWorking = actionInProgress === item.id
              const pct = item.totalCredits && item.remainingCredits != null
                ? Math.round((item.remainingCredits / Math.max(1, item.totalCredits)) * 100)
                : null

              return (
                <View
                  key={item.id}
                  style={[
                    styles.membershipCard,
                    {
                      backgroundColor: isDarkMode ? '#1e293b' : '#ffffff',
                      borderColor: isDarkMode ? '#334155' : '#e2e8f0',
                    },
                  ]}
                >
                  <View style={styles.cardHeader}>
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[
                          styles.membershipName,
                          { color: isDarkMode ? '#f8fafc' : '#0f172a' },
                        ]}
                      >
                        {item.name}
                      </Text>
                      <Text
                        style={[
                          styles.expiryText,
                          { color: isDarkMode ? '#94a3b8' : '#64748b' },
                        ]}
                      >
                        Hạn sử dụng:{' '}
                        {item.expiresAt ? new Date(item.expiresAt).toLocaleDateString('vi-VN', {
                          day: '2-digit',
                          month: '2-digit',
                          year: 'numeric',
                        }) : 'Không giới hạn'}
                      </Text>
                    </View>

                    <View
                      style={[
                        styles.statusPill,
                        { backgroundColor: isFrozen ? '#fef3c7' : '#dcfce7' },
                      ]}
                    >
                      <Text
                        style={[
                          styles.statusText,
                          { color: isFrozen ? '#b45309' : '#15803d' },
                        ]}
                      >
                        {isFrozen ? 'Đang Tạm Dừng' : item.status === 'ACTIVE' ? 'Đang Hoạt Động' : item.status}
                      </Text>
                    </View>
                  </View>

                  {/* Credits & Progress */}
                  <View style={styles.creditProgressBox}>
                    <View style={styles.creditTextRow}>
                      <Text
                        style={[
                          styles.creditRemainNum,
                          { color: isFrozen ? '#f59e0b' : '#4f46e5' },
                        ]}
                      >
                        {item.totalCredits == null ? 'Không giới hạn' : item.remainingCredits ?? 0}{' '}
                        {item.totalCredits != null && <Text style={styles.creditTotalNum}>/ {item.totalCredits} buổi</Text>}
                      </Text>
                      <Text style={[styles.pctText, { color: isDarkMode ? '#94a3b8' : '#64748b' }]}>
                        {pct == null ? '' : `Còn ${pct}%`}
                      </Text>
                    </View>

                    {pct != null && <View style={styles.progressBarBg}>
                      <View
                        style={[
                          styles.progressBarFill,
                          {
                            width: `${Math.min(100, Math.max(0, pct))}%`,
                            backgroundColor: isFrozen ? '#f59e0b' : '#4f46e5',
                          },
                        ]}
                      />
                    </View>}
                  </View>

                  {/* Auto Renew Setting */}
                  <View style={styles.autoRenewRow}>
                    <View style={{ flex: 1 }}>
                      <Text
                        style={[
                          styles.autoRenewTitle,
                          { color: isDarkMode ? '#f8fafc' : '#0f172a' },
                        ]}
                      >
                        Tự động gia hạn khi hết buổi
                      </Text>
                      <Text
                        style={[
                          styles.autoRenewSub,
                          { color: isDarkMode ? '#94a3b8' : '#64748b' },
                        ]}
                      >
                        {item.autoRenew ? 'Đang BẬT' : 'Đang TẮT'}
                      </Text>
                    </View>

                    <Pressable
                      onPress={() => handleToggleAutoRenew(item)}
                      disabled={isWorking}
                      style={[
                        styles.togglePill,
                        { backgroundColor: item.autoRenew ? '#4f46e5' : '#94a3b8' },
                      ]}
                    >
                      <Text style={styles.togglePillText}>
                        {item.autoRenew ? 'BẬT' : 'TẮT'}
                      </Text>
                    </Pressable>
                  </View>

                  {/* Action Buttons */}
                  <View style={styles.cardActions}>
                    <Pressable
                      onPress={() => handleFreezeToggle(item)}
                      disabled={isWorking}
                      style={[
                        styles.freezeBtn,
                        { borderColor: isDarkMode ? '#475569' : '#cbd5e1' },
                      ]}
                    >
                      {isWorking ? (
                        <ActivityIndicator size="small" color="#4f46e5" />
                      ) : (
                        <Text style={[styles.freezeBtnText, { color: isDarkMode ? '#cbd5e1' : '#475569' }]}>
                          {isFrozen ? 'Mở Lại Thẻ' : 'Tạm Dừng Thẻ'}
                        </Text>
                      )}
                    </Pressable>

                    <Pressable
                      onPress={() => onNavigate('ClassesSchedule')}
                      style={styles.bookClassBtn}
                    >
                      <Text style={styles.bookClassBtnText}>Đặt Lớp Ngay</Text>
                    </Pressable>
                  </View>
                </View>
              )
            })}

            {!loading && !loadError && myMemberships.length === 0 && (
              <View style={styles.emptyContainer}>
                <View style={{ marginBottom: 12 }}>
                  <StuvinIcon name="CreditCard" size={36} color="#4f46e5" />
                </View>
                <Text style={[styles.emptyTitle, { color: isDarkMode ? '#f8fafc' : '#0f172a' }]}>
                  Chưa có thẻ hội viên
                </Text>
                <Text style={[styles.emptySub, { color: isDarkMode ? '#94a3b8' : '#64748b' }]}>
                  Hãy chọn một gói tập phù hợp để bắt đầu hành trình cải thiện vóc dáng.
                </Text>
                <Pressable
                  onPress={() => setActiveTab('packages')}
                  style={styles.exploreTiersBtn}
                >
                  <Text style={styles.exploreTiersText}>Xem Bảng Giá Gói</Text>
                </Pressable>
              </View>
            )}
          </View>
        )}

        {activeTab === 'packages' && (
          <View>
            {!loading && !loadError && filteredCatalog.length === 0 && (
              <Text style={styles.emptyText}>Studio hiện chưa mở bán gói hội viên.</Text>
            )}
            {filteredCatalog.map((offering) => (
              <View
                key={offering.id}
                style={[
                  styles.catalogCard,
                  {
                    backgroundColor: isDarkMode ? '#1e293b' : '#ffffff',
                    borderColor: isDarkMode ? '#334155' : '#e2e8f0',
                  },
                ]}
              >

                <Text
                  style={[
                    styles.catalogTitle,
                    { color: isDarkMode ? '#f8fafc' : '#0f172a' },
                  ]}
                >
                  {offering.name}
                </Text>

                <View style={styles.priceRow}>
                  <Text style={[styles.priceAmount, { color: '#4f46e5' }]}>
                    {offering.price.toLocaleString('vi-VN')} {offering.currency}
                  </Text>
                  <Text style={[styles.priceMeta, { color: isDarkMode ? '#94a3b8' : '#64748b' }]}>
                    {offering.credits == null ? 'Không giới hạn' : `${offering.credits} buổi`}
                    {offering.intervalUnit && offering.intervalCount ? ` / ${offering.intervalCount} ${offering.intervalUnit}` : ''}
                  </Text>
                </View>

                <Text
                  style={[
                    styles.catalogDesc,
                    { color: isDarkMode ? '#cbd5e1' : '#475569' },
                  ]}
                >
                  {offering.description || ''}
                </Text>

                <Pressable
                  onPress={() => handleBuyOffering(offering)}
                  style={styles.buyBtn}
                >
                  <Text style={styles.buyBtnText}>Mua Gói Ngay ❯</Text>
                </Pressable>
              </View>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  emptyText: {
    color: '#64748b',
    textAlign: 'center',
    paddingVertical: 24,
  },
  container: {
    flex: 1,
  },
  header: {
    paddingTop: 12,
    paddingHorizontal: 16,
    paddingBottom: 8,
    borderBottomWidth: 1,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  backBtn: {
    marginRight: 10,
    padding: 4,
  },
  backText: {
    fontSize: 18,
    color: '#4f46e5',
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '800',
  },
  content: {
    padding: 16,
    paddingBottom: 40,
  },
  membershipCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    marginBottom: 14,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  membershipName: {
    fontSize: 16,
    fontWeight: '700',
  },
  expiryText: {
    fontSize: 12,
    marginTop: 2,
  },
  statusPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  statusText: {
    fontSize: 11,
    fontWeight: '700',
  },
  creditProgressBox: {
    marginTop: 14,
    marginBottom: 12,
  },
  creditTextRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    marginBottom: 6,
  },
  creditRemainNum: {
    fontSize: 20,
    fontWeight: '800',
  },
  creditTotalNum: {
    fontSize: 13,
    fontWeight: '500',
    color: '#64748b',
  },
  pctText: {
    fontSize: 12,
    fontWeight: '600',
  },
  progressBarBg: {
    height: 8,
    backgroundColor: '#f1f5f9',
    borderRadius: 4,
    overflow: 'hidden',
  },
  progressBarFill: {
    height: '100%',
    borderRadius: 4,
  },
  autoRenewRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  autoRenewTitle: {
    fontSize: 13,
    fontWeight: '600',
  },
  autoRenewSub: {
    fontSize: 11,
    marginTop: 1,
  },
  togglePill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  togglePillText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '700',
  },
  cardActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 10,
  },
  freezeBtn: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  freezeBtnText: {
    fontSize: 12,
    fontWeight: '600',
  },
  bookClassBtn: {
    flex: 1,
    backgroundColor: '#4f46e5',
    paddingVertical: 8,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bookClassBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  emptyContainer: {
    alignItems: 'center',
    paddingVertical: 40,
  },
  emptyIcon: {
    fontSize: 40,
    marginBottom: 8,
  },
  emptyTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  emptySub: {
    fontSize: 13,
    marginTop: 4,
    textAlign: 'center',
  },
  exploreTiersBtn: {
    backgroundColor: '#4f46e5',
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 10,
    marginTop: 16,
  },
  exploreTiersText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  catalogCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    marginBottom: 14,
  },
  catalogBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#ede9fe',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    marginBottom: 8,
  },
  catalogBadgeText: {
    color: '#4f46e5',
    fontSize: 11,
    fontWeight: '700',
  },
  catalogTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 6,
    marginBottom: 8,
  },
  priceAmount: {
    fontSize: 18,
    fontWeight: '800',
  },
  priceMeta: {
    fontSize: 12,
    marginLeft: 6,
  },
  catalogDesc: {
    fontSize: 12,
    lineHeight: 16,
    marginBottom: 14,
  },
  buyBtn: {
    backgroundColor: '#4f46e5',
    paddingVertical: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  buyBtnText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
})
