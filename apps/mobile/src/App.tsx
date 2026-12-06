import './polyfills'
/**
 * STUVIN Native Customer Mobile App
 *
 * Information Architecture:
 * - Unauthenticated Flow: StartApp (full-bleed intro) -> Login / SignUp / ForgotPassword
 * - Authenticated Flow: 4 Bottom Tabs (Home, Feed, Inbox, Account) + Nested Modals
 * - Full Internationalization (Tiếng Việt & English)
 * - Zero mock data, zero 'Powered by' footer
 */

import { useEffect, useState } from 'react'
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  useColorScheme,
} from 'react-native'
import { StatusBar } from 'expo-status-bar'
import { SafeAreaView } from './components/SafeAreaView'
import { OfflineNotice } from './components/OfflineNotice'
import { TabIcon } from './components/TabIcons'
import { authService } from './services/auth'
import { useSessionNavigation } from './navigation/session-navigation'
import {
  type AppScreen,
  type NavigationTarget,
  type RouteParams,
} from './navigation/routes'
import { LanguageProvider, useLanguage } from './i18n'

// Screens (Hero Background Standardized with localhost:4000/)
import { StartAppScreen } from './screens/StartAppScreen'
import { LoginScreen } from './screens/LoginScreen'
import { SignUpScreen } from './screens/SignUpScreen'
import { ForgotPasswordScreen } from './screens/ForgotPasswordScreen'
import { TenantSwitchScreen } from './screens/TenantSwitchScreen'
import { UnauthorizedScreen } from './screens/UnauthorizedScreen'
import { NotFoundScreen } from './screens/NotFoundScreen'

import { CustomerHomeScreen } from './screens/CustomerHomeScreen'
import { DiscoverStudiosScreen } from './screens/DiscoverStudiosScreen'
import { StudioDetailScreen } from './screens/StudioDetailScreen'
import { ClassesScheduleScreen } from './screens/ClassesScheduleScreen'
import { ClassDetailModal } from './screens/ClassDetailModal'
import { AppointmentBookingModal } from './screens/AppointmentBookingModal'
import { AppointmentPaymentScreen } from './screens/AppointmentPaymentScreen'
import { CustomerBookingsScreen } from './screens/CustomerBookingsScreen'
import { MembershipsScreen } from './screens/MembershipsScreen'
import { PaymentCheckoutModal } from './screens/PaymentCheckoutModal'
import { CustomerInboxScreen } from './screens/CustomerInboxScreen'
import { ConversationDetailScreen } from './screens/ConversationDetailScreen'
import { CustomerCommunityScreen } from './screens/CustomerCommunityScreen'
import { CustomerPostDetailScreen } from './screens/CustomerPostDetailScreen'
import { ReferralScreen } from './screens/ReferralScreen'
import { ProductsCatalogScreen } from './screens/ProductsCatalogScreen'
import { GiftCardsScreen } from './screens/GiftCardsScreen'
import { QrCheckInModal } from './screens/QrCheckInModal'
import { CustomerQrScannerScreen } from './screens/CustomerQrScannerScreen'
import { NotificationsCenterScreen } from './screens/NotificationsCenterScreen'
import { CustomerProfileScreen } from './screens/CustomerProfileScreen'

function AppContent() {
  const isDarkMode = useColorScheme() === 'dark'
  const { t } = useLanguage()
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(authService.isAuthenticated())
  const [restoring, setRestoring] = useState(true)

  const [currentTarget, updateCurrentTarget] = useState<NavigationTarget>({
    screen: authService.isAuthenticated() ? 'CustomerHome' : 'StartApp',
  })
  const setCurrentTarget = useSessionNavigation(restoring, updateCurrentTarget)

  // Sync auth state changes
  useEffect(() => {
    const unsubscribe = authService.subscribe((auth) => {
      setIsAuthenticated(auth)
      if (!auth) {
        setCurrentTarget({ screen: 'StartApp' })
      } else {
        setCurrentTarget({ screen: 'CustomerHome' })
      }
    })
    return unsubscribe
  }, [setCurrentTarget])

  useEffect(() => {
    let mounted = true
    void authService
      .restoreSession()
      .catch(() => false)
      .finally(() => {
        if (mounted) setRestoring(false)
      })
    return () => {
      mounted = false
    }
  }, [])

  function navigateTo(screen: AppScreen, params?: RouteParams) {
    setCurrentTarget({ screen, params })
  }

  // 4 Bottom Tabs (STUVIN Standard Architecture) with localized labels
  const bottomTabs: Array<{ id: AppScreen; label: string; iconName: 'home' | 'feed' | 'inbox' | 'account' }> = [
    { id: 'CustomerHome', label: t('tabHome'), iconName: 'home' },
    { id: 'CustomerFeed', label: t('tabFeed'), iconName: 'feed' },
    { id: 'CustomerInbox', label: t('tabInbox'), iconName: 'inbox' },
    { id: 'CustomerAccount', label: t('tabAccount'), iconName: 'account' },
  ]

  // Determine if bottom bar should be visible
  const isBottomTabScreen =
    currentTarget.screen === 'CustomerHome' ||
    currentTarget.screen === 'CustomerFeed' ||
    currentTarget.screen === 'CustomerInbox' ||
    currentTarget.screen === 'CustomerAccount'

  if (restoring) {
    return (
      <View style={[styles.restoringContainer, { backgroundColor: isDarkMode ? '#0f172a' : '#ffffff' }]}>
        <Text style={{ color: isDarkMode ? '#94a3b8' : '#64748b', fontSize: 15 }}>
          {t('loading')}
        </Text>
      </View>
    )
  }

  // 100% Full-bleed screens without safeArea top/bottom padding
  if (currentTarget.screen === 'StartApp') {
    return (
      <View style={styles.fullBleedContainer}>
        <StartAppScreen
          onNavigateToLogin={() => setCurrentTarget({ screen: 'Login' })}
          onNavigateToSignUp={() => setCurrentTarget({ screen: 'SignUp' })}
        />
      </View>
    )
  }

  if (currentTarget.screen === 'Login') {
    return (
      <View style={styles.fullBleedContainer}>
        <LoginScreen
          onLoginSuccess={() => setCurrentTarget({ screen: 'CustomerHome' })}
          onBack={() => setCurrentTarget({ screen: 'StartApp' })}
          onForgotPassword={() => setCurrentTarget({ screen: 'ForgotPassword' })}
        />
      </View>
    )
  }

  if (currentTarget.screen === 'SignUp') {
    const initialStep =
      currentTarget.params && 'step' in currentTarget.params
        ? Number((currentTarget.params as { step?: string }).step)
        : 1
    return (
      <View style={styles.fullBleedContainer}>
        <SignUpScreen
          initialStep={initialStep}
          onSignUpSuccess={() => setCurrentTarget({ screen: 'CustomerHome' })}
          onBack={() => setCurrentTarget({ screen: 'StartApp' })}
        />
      </View>
    )
  }

  if (currentTarget.screen === 'ForgotPassword') {
    return (
      <View style={styles.fullBleedContainer}>
        <ForgotPasswordScreen
          onBack={() => setCurrentTarget({ screen: 'Login' })}
        />
      </View>
    )
  }

  return (
    <SafeAreaView
      style={[
        styles.safeArea,
        { backgroundColor: isDarkMode ? '#0f172a' : '#f8fafc' },
      ]}
    >
      <StatusBar style={isDarkMode ? 'light' : 'dark'} />
      <OfflineNotice />

      {/* Screen Router */}
      <View style={styles.screenContainer}>
        {currentTarget.screen === 'TenantSwitch' && (
          <TenantSwitchScreen
            onSwitched={() => {
              setCurrentTarget({ screen: 'CustomerHome' })
            }}
            onCancel={() => {
              setCurrentTarget({ screen: 'CustomerHome' })
            }}
          />
        )}

        {currentTarget.screen === 'Unauthorized' && (
          <UnauthorizedScreen
            onGoHome={() => setCurrentTarget({ screen: 'CustomerHome' })}
          />
        )}

        {currentTarget.screen === 'NotFound' && (
          <NotFoundScreen
            onGoHome={() => setCurrentTarget({ screen: 'CustomerHome' })}
          />
        )}

        {/* --- 4 BOTTOM TAB SCREENS --- */}
        {currentTarget.screen === 'CustomerHome' && (
          <CustomerHomeScreen
            onNavigate={(screen, params) => navigateTo(screen, params)}
          />
        )}

        {currentTarget.screen === 'CustomerFeed' && (
          <CustomerCommunityScreen
            onNavigate={(screen, params) => navigateTo(screen, params)}
            onSelectPost={(postId) => navigateTo('CustomerPostDetail', { postId })}
          />
        )}

        {currentTarget.screen === 'CustomerInbox' && (
          <CustomerInboxScreen
            onNavigate={(screen, params) => navigateTo(screen, params)}
          />
        )}

        {currentTarget.screen === 'CustomerAccount' && (
          <CustomerProfileScreen
            onNavigate={(screen, params) => navigateTo(screen, params)}
            onLogout={() => authService.logout()}
            onSwitchTenant={() => navigateTo('TenantSwitch')}
          />
        )}

        {/* --- STACK & MODAL FLOWS --- */}
        {currentTarget.screen === 'DiscoverStudios' && (
          <DiscoverStudiosScreen
            onNavigate={(screen, params) => navigateTo(screen, params)}
            onBack={() => navigateTo('CustomerHome')}
          />
        )}

        {currentTarget.screen === 'StudioDetail' && (
          <StudioDetailScreen
            organizationId={currentTarget.params?.organizationId}
            onNavigate={(screen, params) => navigateTo(screen, params)}
            onBack={() => navigateTo('DiscoverStudios')}
          />
        )}

        {currentTarget.screen === 'ClassesSchedule' && (
          <ClassesScheduleScreen
            initialCategory={currentTarget.params?.classFilter}
            onNavigate={(screen, params) => navigateTo(screen, params)}
            onBack={() => navigateTo('CustomerHome')}
          />
        )}

        {currentTarget.screen === 'ClassDetailModal' && (
          <ClassDetailModal
            classScheduleId={currentTarget.params?.classScheduleId}
            classSessionId={currentTarget.params?.sessionId}
            onNavigate={(screen, params) => navigateTo(screen, params)}
            onClose={() => navigateTo('ClassesSchedule')}
          />
        )}

        {currentTarget.screen === 'AppointmentBookingModal' && (
          <AppointmentBookingModal
            onNavigate={(screen, params) => navigateTo(screen, params)}
            onClose={() => navigateTo('ClassesSchedule')}
          />
        )}

        {currentTarget.screen === 'CustomerBookings' && (
          <CustomerBookingsScreen
            onNavigate={(screen, params) => navigateTo(screen, params)}
          />
        )}

        {currentTarget.screen === 'AppointmentPayment' && (
          <AppointmentPaymentScreen
            appointmentId={currentTarget.params?.appointmentId}
            organizationId={currentTarget.params?.organizationId}
            viewerUserId={currentTarget.params?.viewerUserId}
            viewerSessionId={currentTarget.params?.viewerSessionId}
            viewerGeneration={currentTarget.params?.viewerGeneration}
            onClose={() => navigateTo('CustomerBookings')}
          />
        )}

        {currentTarget.screen === 'Memberships' && (
          <MembershipsScreen
            onNavigate={(screen, params) => navigateTo(screen, params)}
            onBack={() => navigateTo('CustomerHome')}
          />
        )}

        {currentTarget.screen === 'PaymentCheckout' && (
          <PaymentCheckoutModal
            offeringId={currentTarget.params?.offeringId}
            amount={currentTarget.params?.amount}
            purpose={currentTarget.params?.purpose}
            serviceName={currentTarget.params?.serviceName}
            onNavigate={(screen, params) => navigateTo(screen, params)}
            onClose={() => navigateTo('Memberships')}
          />
        )}

        {currentTarget.screen === 'ConversationDetail' && (
          <ConversationDetailScreen
            conversationId={currentTarget.params?.conversationId}
            organizationId={currentTarget.params?.organizationId}
            onBack={() => navigateTo('CustomerInbox')}
          />
        )}

        {currentTarget.screen === 'CustomerPostDetail' && (
          <CustomerPostDetailScreen
            postId={currentTarget.params?.postId || ''}
            onBack={() => navigateTo('CustomerFeed')}
          />
        )}

        {currentTarget.screen === 'Referral' && (
          <ReferralScreen
            onNavigate={(screen, params) => navigateTo(screen, params)}
            onBack={() => navigateTo('CustomerHome')}
          />
        )}

        {currentTarget.screen === 'ProductsCatalog' && (
          <ProductsCatalogScreen
            onNavigate={(screen, params) => navigateTo(screen, params)}
            onBack={() => navigateTo('CustomerHome')}
          />
        )}

        {currentTarget.screen === 'GiftCards' && (
          <GiftCardsScreen
            onNavigate={(screen, params) => navigateTo(screen, params)}
            onBack={() => navigateTo('CustomerHome')}
          />
        )}

        {currentTarget.screen === 'QrCheckInModal' && (
          <QrCheckInModal
            onClose={() => navigateTo('CustomerHome')}
          />
        )}

        {currentTarget.screen === 'CustomerQrScanner' && (
          <CustomerQrScannerScreen
            onBack={() => navigateTo('CustomerHome')}
            onSuccess={() => navigateTo('CustomerBookings')}
          />
        )}

        {currentTarget.screen === 'NotificationsCenter' && (
          <NotificationsCenterScreen
            onNavigate={(screen, params) => navigateTo(screen, params)}
            onBack={() => navigateTo('CustomerAccount')}
          />
        )}
      </View>

      {/* Bottom Tab Navigation Bar */}
      {isAuthenticated && isBottomTabScreen && (
        <View
          style={[
            styles.tabBar,
            {
              backgroundColor: isDarkMode ? '#131b2e' : '#ffffff',
              borderTopColor: isDarkMode ? 'rgba(255,255,255,0.08)' : '#f1f5f9',
            },
          ]}
        >
          {bottomTabs.map((tab) => {
            const isActive = currentTarget.screen === tab.id
            const activeColor = isDarkMode ? '#818cf8' : '#4f46e5'
            const inactiveColor = isDarkMode ? '#64748b' : '#94a3b8'
            return (
              <Pressable
                key={tab.id}
                onPress={() => navigateTo(tab.id)}
                style={styles.tabItem}
              >
                <TabIcon
                  name={tab.iconName}
                  focused={isActive}
                  color={isActive ? activeColor : inactiveColor}
                  showBadge={tab.id === 'CustomerInbox'}
                />
                <Text
                  style={[
                    styles.tabLabel,
                    {
                      color: isActive ? activeColor : inactiveColor,
                      fontWeight: isActive ? '700' : '500',
                    },
                  ]}
                >
                  {tab.label}
                </Text>
              </Pressable>
            )
          })}
        </View>
      )}
    </SafeAreaView>
  )
}

export default function App() {
  return (
    <LanguageProvider>
      <AppContent />
    </LanguageProvider>
  )
}

const styles = StyleSheet.create({
  fullBleedContainer: {
    flex: 1,
    backgroundColor: '#ffffff',
  },
  restoringContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  safeArea: {
    flex: 1,
  },
  screenContainer: {
    flex: 1,
  },
  tabBar: {
    flexDirection: 'row',
    borderTopWidth: 1,
    paddingTop: 8,
    paddingBottom: 4,
    justifyContent: 'space-around',
  },
  tabItem: {
    alignItems: 'center',
    justifyContent: 'center',
    flex: 1,
    minHeight: 44,
  },
  tabLabel: {
    fontSize: 11,
  },
})
