/**
 * Customer Referral & Loyalty Screen for STUVIN Mobile App
 *
 * Provides customer referral code, shareable link, 1-tap native sharing,
 * friends invited statistics, and bonus passes reward policy.
 */

import { useEffect, useState } from 'react'
import {
  View,
  Text,
  Pressable,
  ScrollView,
  StyleSheet,
  useColorScheme,
} from 'react-native'
import { mobileApiClient } from '../services/api'
import { shareService } from '../services/share'
import { tenantService } from '../services/tenant'
import { StuvinIcon } from '../components/StuvinIcon'
import { type AppScreen, type RouteParams } from '../navigation/routes'

export interface ReferralScreenProps {
  onNavigate?: (screen: AppScreen, params?: RouteParams) => void
  onBack?: () => void
}

export function ReferralScreen({ onBack }: ReferralScreenProps) {
  const isDarkMode = useColorScheme() === 'dark'
  const activeTenant = tenantService.getActiveTenant()

  const [referralCode, setReferralCode] = useState<string>('')
  const [referralLink, setReferralLink] = useState<string>('')
  const [rewardPolicy, setRewardPolicy] = useState<string>('')
  const [loadError, setLoadError] = useState<string | null>(null)
  const [stats, setStats] = useState({
    totalReferred: 0,
    successfulReferrals: 0,
    earnedPoints: 0,
  })

  async function loadReferral() {
    setLoadError(null)
    try {
      const res = await mobileApiClient.portal.referral()
      if (res?.referralCode) {
        setReferralCode(res.referralCode)
        setReferralLink(res.referralLink || '')
        setRewardPolicy(res.rewardPolicy || '')
        if (res.stats) {
          setStats({
            totalReferred: res.stats.totalReferred,
            successfulReferrals: res.stats.successfulReferrals,
            earnedPoints: res.stats.earnedPoints,
          })
        }
      } else {
        setReferralCode('')
        setReferralLink('')
        setRewardPolicy('')
      }
    } catch {
      setReferralCode('')
      setReferralLink('')
      setRewardPolicy('')
      setLoadError('Không thể tải mã giới thiệu. Vui lòng thử lại.')
    }
  }

  useEffect(() => {
    void loadReferral()
  }, [])

  async function handleShare() {
    if (!referralCode || !referralLink) return
    await shareService.shareReferral({
      referralCode,
      referralLink,
      studioName: activeTenant?.name || 'STUVIN Studio',
    })
  }

  return (
    <ScrollView
      style={[
        styles.container,
        { backgroundColor: isDarkMode ? '#0f172a' : '#f8fafc' },
      ]}
      contentContainerStyle={styles.content}
    >
      {/* Top Header with Back */}
      <View style={styles.header}>
        {onBack && (
          <Pressable onPress={onBack} style={styles.backBtn}>
            <Text style={[styles.backText, { color: isDarkMode ? '#f8fafc' : '#0f172a' }]}>
              ❮ Quay lại
            </Text>
          </Pressable>
        )}
        <Text style={[styles.headerTitle, { color: isDarkMode ? '#f8fafc' : '#0f172a' }]}>
          Mời Bạn Bè & Nhận Quà
        </Text>
      </View>

      {/* Hero Banner */}
      <View
        style={[
          styles.heroCard,
          {
            backgroundColor: isDarkMode ? '#1e293b' : '#4f46e5',
            borderColor: isDarkMode ? '#334155' : '#4f46e5',
          },
        ]}
      >
        <View style={{ marginBottom: 12 }}>
          <StuvinIcon name="Gift" size={40} color="#ffffff" />
        </View>
        <Text style={styles.heroTitle}>Mời bạn bè đến studio</Text>
        <Text style={styles.heroSub}>
          {rewardPolicy || 'Quyền lợi giới thiệu sẽ hiển thị khi studio cấu hình chương trình.'}
        </Text>
      </View>

      {loadError && <Text style={styles.errorText}>{loadError}</Text>}

      {/* Code Card */}
      <View
        style={[
          styles.codeCard,
          {
            backgroundColor: isDarkMode ? '#1e293b' : '#ffffff',
            borderColor: isDarkMode ? '#334155' : '#e2e8f0',
          },
        ]}
      >
        <Text style={[styles.codeCardLabel, { color: isDarkMode ? '#94a3b8' : '#64748b' }]}>
          MÃ GIỚI THIỆU CỦA BẠN
        </Text>

        <View style={styles.codeRow}>
          <Text style={styles.codeText}>{referralCode || 'Chưa có mã'}</Text>
        </View>

        <Text style={[styles.linkPreview, { color: isDarkMode ? '#94a3b8' : '#64748b' }]}>
          {referralLink}
        </Text>

        <Pressable
          onPress={handleShare}
          disabled={!referralCode || !referralLink}
          style={({ pressed }) => [
            styles.shareBtn,
            { opacity: !referralCode || !referralLink ? 0.5 : pressed ? 0.9 : 1 },
          ]}
        >
          <StuvinIcon name="ShareNetwork" size={18} color="#ffffff" />
          <Text style={styles.shareBtnText}>Chia Sẻ Ngay Qua Zalo / Tin Nhắn</Text>
        </Pressable>
      </View>

      {/* Stats Summary */}
      <Text style={[styles.sectionTitle, { color: isDarkMode ? '#f8fafc' : '#0f172a' }]}>
        Thống Kê Giới Thiệu
      </Text>

      <View style={styles.statsRow}>
        <View
          style={[
            styles.statCard,
            {
              backgroundColor: isDarkMode ? '#1e293b' : '#ffffff',
              borderColor: isDarkMode ? '#334155' : '#e2e8f0',
            },
          ]}
        >
          <Text style={styles.statNum}>{stats.totalReferred}</Text>
          <Text style={[styles.statLabel, { color: isDarkMode ? '#94a3b8' : '#64748b' }]}>
            Bạn bè đã gửi
          </Text>
        </View>

        <View
          style={[
            styles.statCard,
            {
              backgroundColor: isDarkMode ? '#1e293b' : '#ffffff',
              borderColor: isDarkMode ? '#334155' : '#e2e8f0',
            },
          ]}
        >
          <Text style={[styles.statNum, { color: '#4f46e5' }]}>
            {stats.successfulReferrals}
          </Text>
          <Text style={[styles.statLabel, { color: isDarkMode ? '#94a3b8' : '#64748b' }]}>
            Đã kích hoạt gói
          </Text>
        </View>

        <View
          style={[
            styles.statCard,
            {
              backgroundColor: isDarkMode ? '#1e293b' : '#ffffff',
              borderColor: isDarkMode ? '#334155' : '#e2e8f0',
            },
          ]}
        >
          <Text style={[styles.statNum, { color: '#16a34a' }]}>
            +{stats.earnedPoints}
          </Text>
          <Text style={[styles.statLabel, { color: isDarkMode ? '#94a3b8' : '#64748b' }]}>
            Điểm đã nhận
          </Text>
        </View>
      </View>

      {/* Policy Details */}
      <View
        style={[
          styles.policyBox,
          {
            backgroundColor: isDarkMode ? '#1e293b' : '#ffffff',
            borderColor: isDarkMode ? '#334155' : '#e2e8f0',
          },
        ]}
      >
        <Text style={[styles.policyTitle, { color: isDarkMode ? '#f8fafc' : '#0f172a' }]}>
          Quy Định Nhận Thưởng
        </Text>
        <Text style={[styles.policyItem, { color: isDarkMode ? '#cbd5e1' : '#475569' }]}>
          {rewardPolicy || 'Studio chưa công bố chính sách thưởng.'}
        </Text>
      </View>
    </ScrollView>
  )
}

const styles = StyleSheet.create({
  errorText: {
    color: '#ef4444',
    textAlign: 'center',
    paddingVertical: 10,
  },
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
  heroCard: {
    borderRadius: 20,
    padding: 20,
    alignItems: 'center',
    marginBottom: 16,
    borderWidth: 1,
    shadowColor: '#4f46e5',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.2,
    shadowRadius: 12,
    elevation: 4,
  },
  heroEmoji: {
    fontSize: 36,
    marginBottom: 8,
  },
  heroTitle: {
    color: '#ffffff',
    fontSize: 18,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: 6,
  },
  heroSub: {
    color: '#e0e7ff',
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 18,
  },
  codeCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 18,
    marginBottom: 20,
    alignItems: 'center',
  },
  codeCardLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
    marginBottom: 10,
  },
  codeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 10,
  },
  codeText: {
    fontSize: 22,
    fontWeight: '900',
    color: '#4f46e5',
    letterSpacing: 1,
  },
  copyBtn: {
    backgroundColor: '#ede9fe',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 8,
  },
  copyBtnText: {
    color: '#4f46e5',
    fontSize: 12,
    fontWeight: '700',
  },
  linkPreview: {
    fontSize: 11,
    marginBottom: 16,
  },
  shareBtn: {
    backgroundColor: '#4f46e5',
    width: '100%',
    height: 48,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  shareBtnIcon: {
    fontSize: 16,
  },
  shareBtnText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    marginBottom: 12,
  },
  statsRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 20,
  },
  statCard: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1,
    padding: 12,
    alignItems: 'center',
  },
  statNum: {
    fontSize: 20,
    fontWeight: '800',
    marginBottom: 2,
  },
  statLabel: {
    fontSize: 10,
    fontWeight: '600',
    textAlign: 'center',
  },
  policyBox: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 16,
    gap: 8,
  },
  policyTitle: {
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 4,
  },
  policyItem: {
    fontSize: 12,
    lineHeight: 18,
  },
})
