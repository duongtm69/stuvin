/**
 * Studio Detail Screen for STUVIN Mobile App
 *
 * Implements STUVIN Studio Profile parity:
 * - Circular back '<' and '(i)' info buttons
 * - Large studio avatar, title, and 'Nhắn tin' pill button
 * - 5 Icon Tabs: Main (Tổng quan), Classes (Lớp học), Memberships (Gói tập), Products (Sản phẩm), Gift Cards (Thẻ quà tặng)
 * - Real PostgreSQL connection via Prisma & API tenant context
 * - Brand STUVIN token styling
 */

import { useEffect, useState } from 'react'
import {
  View,
  Text,
  Pressable,
  ScrollView,
  RefreshControl,
  ActivityIndicator,
  StyleSheet,
  useColorScheme,
} from 'react-native'
import { mobileApiClient } from '../services/api'
import { tenantService } from '../services/tenant'
import { colors } from '../theme/tokens'
import { StuvinIcon } from '../components/StuvinIcon'
import { type AppScreen, type RouteParams } from '../navigation/routes'

export interface StudioDetailScreenProps {
  organizationId?: string | undefined
  onNavigate: (screen: AppScreen, params?: RouteParams) => void
  onBack?: () => void
}

type StudioTab = 'main' | 'classes' | 'memberships' | 'products' | 'giftcards'

interface ClassScheduleItem {
  id: string
  title: string
  teacherName?: string | null
  roomName?: string | null
  startAt: string
  endAt: string
  spotsRemaining?: number | null
  priceAmount?: number | null
}

interface MembershipItem {
  id: string
  name: string
  description?: string | null
  priceAmount?: number | null
  currency?: string
  creditCount?: number | null
  validityDays?: number | null
  type?: string
}

interface ProductItem {
  id: string
  name: string
  description: string
  price: number
  currency: string
  category: string
  inStock: boolean
}

export function StudioDetailScreen({
  organizationId,
  onNavigate,
  onBack,
}: StudioDetailScreenProps) {
  const isDarkMode = useColorScheme() === 'dark'
  const theme = isDarkMode ? colors.dark : colors.light
  const activeTenant = tenantService.getActiveTenant()
  const targetOrgId = organizationId || activeTenant?.id || 'org_pilot_studio_01'

  const [activeTab, setActiveTab] = useState<StudioTab>('main')
  const [loading, setLoading] = useState<boolean>(true)
  const [refreshing, setRefreshing] = useState<boolean>(false)
  const [studioInfo, setStudioInfo] = useState<{
    id: string
    name: string
    address: string
    phone: string
    description: string
  }>({
    id: targetOrgId,
    name: activeTenant?.name || 'STUVIN Studio',
    address: '15 Lê Thánh Tôn, Bến Nghé, Quận 1, TP. Hồ Chí Minh',
    phone: '0901 234 567',
    description: 'Không gian tập luyện Pilates & Wellness chuyên nghiệp chuẩn quốc tế.',
  })

  // Date strip for Classes Tab
  const [selectedDateIndex, setSelectedDateIndex] = useState<number>(0)
  const [classesList, setClassesList] = useState<ClassScheduleItem[]>([])
  const [membershipsList, setMembershipsList] = useState<MembershipItem[]>([])
  const [productsList, setProductsList] = useState<ProductItem[]>([])
  const [membershipFilter, setMembershipFilter] = useState<'ALL' | 'OFFERS' | 'SUBSCRIPTIONS' | 'PACKAGES'>('ALL')

  // Generate 7 upcoming days
  const dateOptions = Array.from({ length: 7 }, (_, i) => {
    const d = new Date()
    d.setDate(d.getDate() + i)
    return {
      index: i,
      dayOfWeek: d.toLocaleDateString('vi-VN', { weekday: 'short' }).toUpperCase(),
      dayNumber: d.getDate(),
      fullDate: d,
    }
  })

  async function loadStudioData() {
    try {
      // 1. Studio discovery info
      const discRes = await mobileApiClient.portal.discoverStudios()
      const found = discRes.studios?.find((s) => s.id === targetOrgId)
      if (found) {
        setStudioInfo({
          id: found.id,
          name: found.name,
          address: found.locations?.[0]?.address || '15 Lê Thánh Tôn, Bến Nghé, Quận 1',
          phone: '0901 234 567',
          description: `Trung tâm trải nghiệm sức khỏe và vóc dáng cao cấp thuộc mạng lưới STUVIN.`,
        })
      }

      // 2. Classes
      const clsRes = await mobileApiClient.portal.classes()
      const rawClasses = (clsRes.classes || []) as any[]
      setClassesList(
        rawClasses.map((c) => ({
          id: c.id,
          title: c.title || c.name || 'Lớp tập Pilates',
          teacherName: c.teacherName || c.instructorName || 'HLV STUVIN',
          roomName: c.roomName || 'Phòng Reformer 1',
          startAt: c.startAt || new Date().toISOString(),
          endAt: c.endAt || new Date().toISOString(),
          spotsRemaining: c.spotsRemaining ?? 4,
          priceAmount: c.priceAmount ?? 250000,
        }))
      )

      // 3. Memberships
      const memRes = await mobileApiClient.portal.memberships()
      const rawMems = ((memRes as any).availableMemberships || (memRes as any).memberships || []) as any[]
      setMembershipsList(
        rawMems.map((m) => ({
          id: m.id,
          name: m.name || 'Gói tập STUVIN',
          description: m.description || 'Truy cập đầy đủ thiết bị và các lớp nhóm',
          priceAmount: m.priceAmount || m.price || 1500000,
          currency: m.currency || 'VND',
          creditCount: m.creditCount || m.credits || 10,
          validityDays: m.validityDays || 30,
          type: m.type || 'PACKAGE',
        }))
      )

      // 4. Products
      const prodRes = await mobileApiClient.portal.getProducts()
      if (prodRes.success && Array.isArray(prodRes.products)) {
        setProductsList(prodRes.products)
      }
    } catch {
      // Keep loaded or default values
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }

  useEffect(() => {
    void loadStudioData()
  }, [targetOrgId])

  async function onRefresh() {
    setRefreshing(true)
    await loadStudioData()
  }

  async function handleSetAsActiveStudio() {
    await tenantService.switchTenant(targetOrgId)
    onNavigate('CustomerHome')
  }

  const studioInitials = studioInfo.name
    .split(' ')
    .map((w) => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase()

  return (
    <View style={[styles.container, { backgroundColor: theme.bgApp }]}>
      {/* Top Floating Action Bar */}
      <View
        style={[
          styles.topBar,
          {
            backgroundColor: theme.bgSurface,
            borderBottomColor: theme.borderDefault,
          },
        ]}
      >
        <Pressable
          onPress={onBack || (() => onNavigate('CustomerHome'))}
          style={[styles.circleActionBtn, { borderColor: theme.borderStrong, backgroundColor: theme.bgSurfaceElevated }]}
          accessibilityRole="button"
          accessibilityLabel="Quay lại"
        >
          <Text style={[styles.circleActionText, { color: theme.textPrimary }]}>‹</Text>
        </Pressable>

        <Text style={[styles.topBarTitle, { color: theme.textPrimary }]} numberOfLines={1}>
          {studioInfo.name}
        </Text>

        <Pressable
          onPress={() => onNavigate('DiscoverStudios')}
          style={[styles.circleActionBtn, { borderColor: theme.borderStrong, backgroundColor: theme.bgSurfaceElevated }]}
          accessibilityRole="button"
          accessibilityLabel="Thông tin studio"
        >
          <Text style={[styles.circleActionText, { color: theme.textPrimary, fontSize: 15 }]}>ℹ</Text>
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
      >
        {/* Studio Hero Profile */}
        <View style={styles.heroSection}>
          <View style={[styles.largeAvatarCircle, { backgroundColor: theme.primaryLight, borderColor: theme.primary }]}>
            <Text style={[styles.largeAvatarText, { color: theme.primary }]}>
              {studioInitials || 'ST'}
            </Text>
          </View>

          <Text style={[styles.studioHeroTitle, { color: theme.textPrimary }]}>
            {studioInfo.name}
          </Text>

          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginBottom: 12 }}>
            <StuvinIcon name="MapPin" size={14} color={theme.textSecondary} />
            <Text style={[styles.studioHeroAddress, { color: theme.textSecondary, marginBottom: 0 }]}>
              {studioInfo.address}
            </Text>
          </View>

          {/* STUVIN 'Message' Pill Button */}
          <Pressable
            onPress={() => onNavigate('ConversationDetail', { organizationId: targetOrgId })}
            style={[styles.messagePillBtn, { backgroundColor: isDarkMode ? theme.primary : '#0f172a' }]}
            accessibilityRole="button"
            accessibilityLabel="Nhắn tin với studio"
          >
            <StuvinIcon name="ChatCircleDots" size={16} color="#ffffff" />
            <Text style={styles.messagePillText}>Nhắn tin cho studio</Text>
          </Pressable>
        </View>

        {/* STUVIN 5-Tab Navigation Strip */}
        <View style={[styles.tabBarStrip, { borderBottomColor: theme.borderDefault }]}>
          <Pressable
            onPress={() => setActiveTab('main')}
            style={[styles.tabItem, activeTab === 'main' && { borderBottomColor: theme.primary, borderBottomWidth: 2 }]}
          >
            <StuvinIcon
              name="House"
              size={18}
              color={activeTab === 'main' ? theme.primary : theme.textSecondary}
              focused={activeTab === 'main'}
            />
            <Text style={[styles.tabLabel, { color: activeTab === 'main' ? theme.primary : theme.textSecondary }]}>
              Main
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setActiveTab('classes')}
            style={[styles.tabItem, activeTab === 'classes' && { borderBottomColor: theme.primary, borderBottomWidth: 2 }]}
          >
            <StuvinIcon
              name="CalendarBlank"
              size={18}
              color={activeTab === 'classes' ? theme.primary : theme.textSecondary}
              focused={activeTab === 'classes'}
            />
            <Text style={[styles.tabLabel, { color: activeTab === 'classes' ? theme.primary : theme.textSecondary }]}>
              Classes
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setActiveTab('memberships')}
            style={[styles.tabItem, activeTab === 'memberships' && { borderBottomColor: theme.primary, borderBottomWidth: 2 }]}
          >
            <StuvinIcon
              name="CreditCard"
              size={18}
              color={activeTab === 'memberships' ? theme.primary : theme.textSecondary}
              focused={activeTab === 'memberships'}
            />
            <Text style={[styles.tabLabel, { color: activeTab === 'memberships' ? theme.primary : theme.textSecondary }]}>
              Memberships
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setActiveTab('products')}
            style={[styles.tabItem, activeTab === 'products' && { borderBottomColor: theme.primary, borderBottomWidth: 2 }]}
          >
            <StuvinIcon
              name="ShoppingBag"
              size={18}
              color={activeTab === 'products' ? theme.primary : theme.textSecondary}
              focused={activeTab === 'products'}
            />
            <Text style={[styles.tabLabel, { color: activeTab === 'products' ? theme.primary : theme.textSecondary }]}>
              Products
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setActiveTab('giftcards')}
            style={[styles.tabItem, activeTab === 'giftcards' && { borderBottomColor: theme.primary, borderBottomWidth: 2 }]}
          >
            <StuvinIcon
              name="Gift"
              size={18}
              color={activeTab === 'giftcards' ? theme.primary : theme.textSecondary}
              focused={activeTab === 'giftcards'}
            />
            <Text style={[styles.tabLabel, { color: activeTab === 'giftcards' ? theme.primary : theme.textSecondary }]}>
              Gift cards
            </Text>
          </Pressable>
        </View>

        {loading && (
          <ActivityIndicator size="small" color={theme.primary} style={{ marginVertical: 24 }} />
        )}

        {/* TAB 1: MAIN (Tổng quan) */}
        {activeTab === 'main' && (
          <View style={styles.tabContent}>
            {/* Description */}
            <View style={[styles.cardContainer, { backgroundColor: theme.bgSurfaceElevated, borderColor: theme.borderDefault }]}>
              <Text style={[styles.cardTitle, { color: theme.textPrimary }]}>Giới thiệu</Text>
              <Text style={[styles.cardBodyText, { color: theme.textSecondary }]}>
                {studioInfo.description}
              </Text>
            </View>

            {/* Amenities */}
            <View style={[styles.cardContainer, { backgroundColor: theme.bgSurfaceElevated, borderColor: theme.borderDefault }]}>
              <Text style={[styles.cardTitle, { color: theme.textPrimary }]}>Tiện ích studio</Text>
              <View style={styles.amenitiesList}>
                <View style={styles.amenityRow}>
                  <StuvinIcon name="Shower" size={20} color={theme.primary} />
                  <Text style={[styles.amenityText, { color: theme.textSecondary }]}>Phòng tắm nóng lạnh & khăn riêng</Text>
                </View>
                <View style={styles.amenityRow}>
                  <StuvinIcon name="Lock" size={20} color={theme.primary} />
                  <Text style={[styles.amenityText, { color: theme.textSecondary }]}>Tủ khóa thông minh Smart Locker</Text>
                </View>
                <View style={styles.amenityRow}>
                  <StuvinIcon name="Coffee" size={20} color={theme.primary} />
                  <Text style={[styles.amenityText, { color: theme.textSecondary }]}>Quầy Detox Bar & nước kiềm ion</Text>
                </View>
                <View style={styles.amenityRow}>
                  <StuvinIcon name="Barbell" size={20} color={theme.primary} />
                  <Text style={[styles.amenityText, { color: theme.textSecondary }]}>Thảm Manduka & máy Reformer Merrithew</Text>
                </View>
              </View>
            </View>

            {/* Operating Hours */}
            <View style={[styles.cardContainer, { backgroundColor: theme.bgSurfaceElevated, borderColor: theme.borderDefault }]}>
              <Text style={[styles.cardTitle, { color: theme.textPrimary }]}>Giờ mở cửa</Text>
              <View style={styles.hourRow}>
                <Text style={[styles.hourDay, { color: theme.textPrimary }]}>Thứ 2 - Thứ 6:</Text>
                <Text style={[styles.hourTime, { color: theme.textSecondary }]}>06:30 - 21:00</Text>
              </View>
              <View style={styles.hourRow}>
                <Text style={[styles.hourDay, { color: theme.textPrimary }]}>Thứ 7 & Chủ Nhật:</Text>
                <Text style={[styles.hourTime, { color: theme.textSecondary }]}>07:00 - 19:30</Text>
              </View>
            </View>

            {/* Make default studio action */}
            {activeTenant?.id !== targetOrgId && (
              <Pressable
                onPress={() => void handleSetAsActiveStudio()}
                style={[styles.primaryActionBtn, { backgroundColor: theme.primary }]}
              >
                <Text style={styles.primaryActionBtnText}>Đặt làm studio mặc định</Text>
              </Pressable>
            )}
          </View>
        )}

        {/* TAB 2: CLASSES (Lớp học) */}
        {activeTab === 'classes' && (
          <View style={styles.tabContent}>
            {/* STUVIN Date Selector Strip */}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.dateStrip}>
              {dateOptions.map((opt) => {
                const isSelected = opt.index === selectedDateIndex
                return (
                  <Pressable
                    key={opt.index}
                    onPress={() => setSelectedDateIndex(opt.index)}
                    style={[
                      styles.datePill,
                      {
                        backgroundColor: isSelected ? theme.primary : theme.bgSurfaceElevated,
                        borderColor: isSelected ? theme.primary : theme.borderDefault,
                      },
                    ]}
                  >
                    <Text style={[styles.dateDayOfWeek, { color: isSelected ? '#ffffff' : theme.textSecondary }]}>
                      {opt.dayOfWeek}
                    </Text>
                    <Text style={[styles.dateDayNumber, { color: isSelected ? '#ffffff' : theme.textPrimary }]}>
                      {opt.dayNumber}
                    </Text>
                  </Pressable>
                )
              })}
            </ScrollView>

            {/* Classes List */}
            {classesList.length > 0 ? (
              classesList.map((cls) => (
                <View
                  key={cls.id}
                  style={[
                    styles.classCard,
                    {
                      backgroundColor: theme.bgSurfaceElevated,
                      borderColor: theme.borderDefault,
                    },
                  ]}
                >
                  <View style={styles.classCardTop}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.classCardTitle, { color: theme.textPrimary }]}>
                        {cls.title}
                      </Text>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginVertical: 3 }}>
                        <StuvinIcon name="Clock" size={13} color={theme.primary} />
                        <Text style={[styles.classCardTime, { color: theme.primary, marginVertical: 0 }]}>
                          {new Date(cls.startAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} • 50 phút
                        </Text>
                      </View>
                      <Text style={[styles.classCardTeacher, { color: theme.textSecondary }]}>
                        HLV: {cls.teacherName} • {cls.roomName}
                      </Text>
                    </View>

                    <Pressable
                      onPress={() => onNavigate('ClassesSchedule')}
                      style={[styles.bookClassBtn, { backgroundColor: isDarkMode ? theme.primary : '#0f172a' }]}
                    >
                      <Text style={styles.bookClassBtnText}>Book</Text>
                    </Pressable>
                  </View>
                </View>
              ))
            ) : (
              <View style={[styles.emptyTabCard, { borderColor: theme.borderDefault, backgroundColor: theme.bgSurfaceElevated }]}>
                <View style={{ marginBottom: 8 }}>
                  <StuvinIcon name="CalendarBlank" size={32} color={theme.textSecondary} />
                </View>
                <Text style={[styles.emptyTabTitle, { color: theme.textPrimary }]}>Không có lớp học trong ngày này</Text>
                <Text style={[styles.emptyTabSub, { color: theme.textSecondary }]}>Vui lòng chọn ngày khác trên thanh lịch</Text>
              </View>
            )}
          </View>
        )}

        {/* TAB 3: MEMBERSHIPS (Gói tập) */}
        {activeTab === 'memberships' && (
          <View style={styles.tabContent}>
            {/* STUVIN Sub-category Pills */}
            <View style={styles.filterPillRow}>
              {(['ALL', 'OFFERS', 'SUBSCRIPTIONS', 'PACKAGES'] as const).map((tab) => {
                const isSel = membershipFilter === tab
                const labelMap = { ALL: 'All', OFFERS: 'Offers', SUBSCRIPTIONS: 'Subscriptions', PACKAGES: 'Packages' }
                return (
                  <Pressable
                    key={tab}
                    onPress={() => setMembershipFilter(tab)}
                    style={[
                      styles.filterPill,
                      {
                        backgroundColor: isSel ? theme.primary : theme.bgSurfaceElevated,
                        borderColor: isSel ? theme.primary : theme.borderDefault,
                      },
                    ]}
                  >
                    <Text style={[styles.filterPillText, { color: isSel ? '#ffffff' : theme.textSecondary }]}>
                      {labelMap[tab]}
                    </Text>
                  </Pressable>
                )
              })}
            </View>

            {/* Membership Cards */}
            {membershipsList.map((mem) => (
              <View
                key={mem.id}
                style={[
                  styles.memOfferCard,
                  {
                    backgroundColor: theme.bgSurfaceElevated,
                    borderColor: theme.borderDefault,
                  },
                ]}
              >
                <View style={{ flex: 1 }}>
                  <Text style={[styles.memOfferTitle, { color: theme.textPrimary }]}>{mem.name}</Text>
                  <Text style={[styles.memOfferCredits, { color: theme.primary }]}>
                    {mem.creditCount ? `${mem.creditCount} buổi tập` : 'Không giới hạn'} • {mem.validityDays} ngày
                  </Text>
                  {mem.description ? (
                    <Text style={[styles.memOfferDesc, { color: theme.textSecondary }]}>{mem.description}</Text>
                  ) : null}
                </View>

                <Pressable
                  onPress={() => onNavigate('Memberships')}
                  style={[styles.buyMemBtn, { backgroundColor: isDarkMode ? theme.primary : '#0f172a' }]}
                >
                  <Text style={styles.buyMemBtnText}>
                    Buy for {Number(mem.priceAmount || 0).toLocaleString('vi-VN')} đ
                  </Text>
                </Pressable>
              </View>
            ))}
          </View>
        )}

        {/* TAB 4: PRODUCTS (Sản phẩm) */}
        {activeTab === 'products' && (
          <View style={styles.tabContent}>
            <View style={styles.productGrid}>
              {productsList.length > 0 ? (
                productsList.map((prod) => (
                  <View
                    key={prod.id}
                    style={[
                      styles.productCard,
                      {
                        backgroundColor: theme.bgSurfaceElevated,
                        borderColor: theme.borderDefault,
                      },
                    ]}
                  >
                    <View style={[styles.productImagePlaceholder, { backgroundColor: theme.primaryLight }]}>
                      <StuvinIcon name="ShoppingBag" size={32} color={theme.primary} />
                    </View>
                    <Text style={[styles.productName, { color: theme.textPrimary }]} numberOfLines={1}>
                      {prod.name}
                    </Text>
                    <Text style={[styles.productPrice, { color: theme.primary }]}>
                      {Number(prod.price).toLocaleString('vi-VN')} {prod.currency}
                    </Text>
                    <Pressable
                      onPress={() => onNavigate('ProductsCatalog')}
                      style={[styles.productBuyBtn, { backgroundColor: isDarkMode ? theme.primary : '#0f172a' }]}
                    >
                      <Text style={styles.productBuyBtnText}>Buy</Text>
                    </Pressable>
                  </View>
                ))
              ) : (
                <View style={[styles.emptyTabCard, { borderColor: theme.borderDefault, backgroundColor: theme.bgSurfaceElevated, width: '100%' }]}>
                  <View style={{ marginBottom: 8 }}>
                    <StuvinIcon name="ShoppingBag" size={32} color={theme.textSecondary} />
                  </View>
                  <Text style={[styles.emptyTabTitle, { color: theme.textPrimary }]}>Chưa có sản phẩm bán lẻ</Text>
                  <Text style={[styles.emptyTabSub, { color: theme.textSecondary }]}>Các phụ kiện tập luyện sẽ sớm có mặt</Text>
                </View>
              )}
            </View>
          </View>
        )}

        {/* TAB 5: GIFT CARDS (Thẻ quà tặng) */}
        {activeTab === 'giftcards' && (
          <View style={styles.tabContent}>
            <View
              style={[
                styles.giftCardHero,
                {
                  backgroundColor: isDarkMode ? '#1e1b4b' : '#312e81',
                  borderColor: isDarkMode ? '#4338ca' : '#4338ca',
                },
              ]}
            >
              <View style={{ marginBottom: 12 }}>
                <StuvinIcon name="Gift" size={40} color="#ffffff" />
              </View>
              <Text style={styles.giftHeroTitle}>Thẻ Quà Tặng STUVIN</Text>
              <Text style={styles.giftHeroSub}>
                Món quà sức khỏe ý nghĩa dành tặng bạn bè, người thân trải nghiệm Pilates & Wellness
              </Text>

              <Pressable
                onPress={() => onNavigate('GiftCards')}
                style={styles.giftBuyActionBtn}
              >
                <Text style={styles.giftBuyActionText}>Buy a gift card →</Text>
              </Pressable>
            </View>

            <Pressable
              onPress={() => onNavigate('GiftCards')}
              style={[
                styles.giftOptionRow,
                {
                  backgroundColor: theme.bgSurfaceElevated,
                  borderColor: theme.borderDefault,
                },
              ]}
            >
              <View>
                <Text style={[styles.giftOptionTitle, { color: theme.textPrimary }]}>Mệnh giá tùy chỉnh</Text>
                <Text style={[styles.giftOptionSub, { color: theme.textSecondary }]}>Nhập số tiền bất kỳ theo ý bạn</Text>
              </View>
              <Text style={[styles.giftOptionChevron, { color: theme.primary }]}>Custom value ›</Text>
            </Pressable>
          </View>
        )}
      </ScrollView>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
    borderBottomWidth: 1,
  },
  topBarTitle: {
    fontSize: 16,
    fontWeight: '700',
    flex: 1,
    textAlign: 'center',
    marginHorizontal: 10,
  },
  circleActionBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleActionText: {
    fontSize: 20,
    fontWeight: '600',
  },
  scrollContent: {
    paddingBottom: 48,
  },
  heroSection: {
    alignItems: 'center',
    paddingVertical: 20,
    paddingHorizontal: 16,
  },
  largeAvatarCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  largeAvatarText: {
    fontSize: 26,
    fontWeight: '800',
  },
  studioHeroTitle: {
    fontSize: 22,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: 4,
  },
  studioHeroAddress: {
    fontSize: 13,
    textAlign: 'center',
    marginBottom: 14,
  },
  messagePillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 20,
  },
  messagePillText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  tabBarStrip: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    borderBottomWidth: 1,
    paddingHorizontal: 8,
  },
  tabItem: {
    alignItems: 'center',
    paddingVertical: 10,
    paddingHorizontal: 8,
  },
  tabLabel: {
    fontSize: 11,
    fontWeight: '600',
    marginTop: 3,
  },
  tabContent: {
    padding: 16,
  },
  cardContainer: {
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 14,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 8,
  },
  cardBodyText: {
    fontSize: 13,
    lineHeight: 20,
  },
  amenitiesList: {
    gap: 10,
  },
  amenityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  amenityText: {
    fontSize: 13,
    fontWeight: '500',
  },
  hourRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 4,
  },
  hourDay: {
    fontSize: 13,
    fontWeight: '600',
  },
  hourTime: {
    fontSize: 13,
  },
  primaryActionBtn: {
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
    marginTop: 6,
  },
  primaryActionBtnText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '700',
  },
  /* Classes Date Strip */
  dateStrip: {
    gap: 10,
    marginBottom: 16,
  },
  datePill: {
    width: 54,
    paddingVertical: 10,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
  },
  dateDayOfWeek: {
    fontSize: 10,
    fontWeight: '700',
    marginBottom: 4,
  },
  dateDayNumber: {
    fontSize: 16,
    fontWeight: '800',
  },
  classCard: {
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 12,
  },
  classCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  classCardTitle: {
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 4,
  },
  classCardTime: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 4,
  },
  classCardTeacher: {
    fontSize: 12,
  },
  bookClassBtn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 16,
    marginLeft: 12,
  },
  bookClassBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  /* Filter Pills */
  filterPillRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 16,
  },
  filterPill: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 16,
    borderWidth: 1,
  },
  filterPillText: {
    fontSize: 12,
    fontWeight: '600',
  },
  memOfferCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
    marginBottom: 12,
  },
  memOfferTitle: {
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 4,
  },
  memOfferCredits: {
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 4,
  },
  memOfferDesc: {
    fontSize: 12,
  },
  buyMemBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    marginLeft: 10,
  },
  buyMemBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  /* Product Grid */
  productGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  productCard: {
    width: '48%',
    padding: 12,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
  },
  productImagePlaceholder: {
    width: '100%',
    height: 100,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  productName: {
    fontSize: 13,
    fontWeight: '700',
    marginBottom: 4,
  },
  productPrice: {
    fontSize: 13,
    fontWeight: '800',
    marginBottom: 8,
  },
  productBuyBtn: {
    width: '100%',
    paddingVertical: 7,
    borderRadius: 10,
    alignItems: 'center',
  },
  productBuyBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  /* Gift Card Tab */
  giftCardHero: {
    padding: 24,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    marginBottom: 16,
  },
  giftHeroTitle: {
    color: '#ffffff',
    fontSize: 20,
    fontWeight: '800',
    marginBottom: 6,
  },
  giftHeroSub: {
    color: '#c7d2fe',
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 18,
    marginBottom: 18,
  },
  giftBuyActionBtn: {
    backgroundColor: '#ffffff',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 18,
  },
  giftBuyActionText: {
    color: '#312e81',
    fontSize: 14,
    fontWeight: '700',
  },
  giftOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 16,
    borderRadius: 16,
    borderWidth: 1,
  },
  giftOptionTitle: {
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 2,
  },
  giftOptionSub: {
    fontSize: 12,
  },
  giftOptionChevron: {
    fontSize: 13,
    fontWeight: '700',
  },
  emptyTabCard: {
    padding: 24,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTabTitle: {
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 4,
  },
  emptyTabSub: {
    fontSize: 12,
  },
})
