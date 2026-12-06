/**
 * Native Start / Intro Screen for STUVIN Mobile App
 *
 * Implements STUVIN 'Start App' aesthetic with 100% edge-to-edge full screen:
 * - Full-bleed background mesh gradient (zero top/bottom white bars)
 * - Centered STUVIN brand logo & wordmark
 * - "Move. Connect. Inspire." tagline
 * - Language switcher pill (VI / EN)
 * - STUVIN dual action pills: 'Sign Up' & 'Log In'
 * - Zero 'Powered by' footer
 */

import {
  Dimensions,
  Image,
  Pressable,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { useLanguage } from '../i18n'

export interface StartAppScreenProps {
  onNavigateToLogin: () => void
  onNavigateToSignUp: () => void
}

export function StartAppScreen({
  onNavigateToLogin,
  onNavigateToSignUp,
}: StartAppScreenProps) {
  const { language, setLanguage, t } = useLanguage()
  const { width: screenWidth, height: screenHeight } = Dimensions.get('screen')

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" translucent backgroundColor="transparent" />

      {/* 100% Full-Bleed Edge-to-Edge Background with Hero Mesh Glow */}
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, width: screenWidth, height: screenHeight }}>
        <Image
          source={require('../../assets/start-hero-subtle.png')}
          style={{ width: screenWidth, height: screenHeight }}
          resizeMode="cover"
        />
      </View>

      {/* Top Header Row with Language Switcher */}
      <View style={styles.topBar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('selectLanguagePrompt')}
          onPress={() => {
            void setLanguage(language === 'vi' ? 'en' : 'vi')
          }}
          style={styles.langPill}
        >
          <Text style={styles.langPillText}>
            {language === 'vi' ? '🇻🇳 Tiếng Việt' : '🇬🇧 English'}
          </Text>
        </Pressable>
      </View>

      {/* Brand Hero Center */}
      <View style={styles.heroCenter}>
        <View style={styles.logoContainer}>
          <Image
            source={require('../../assets/logo-icon.png')}
            style={styles.brandLogo}
            resizeMode="contain"
          />
        </View>

        <Text style={styles.brandWordmark}>{t('brandName')}</Text>
        <Text style={styles.brandTagline}>{t('tagline')}</Text>
      </View>

      {/* STUVIN Start App Dual Button Pill Row */}
      <View style={styles.landingActions}>
        <Pressable
          onPress={onNavigateToSignUp}
          style={styles.signUpPill}
          accessibilityRole="button"
          accessibilityLabel={t('startSignUp')}
        >
          <Text style={styles.signUpPillText}>{t('startSignUp')}</Text>
        </Pressable>

        <Pressable
          onPress={onNavigateToLogin}
          style={styles.loginPill}
          accessibilityRole="button"
          accessibilityLabel={t('startLogIn')}
        >
          <Text style={styles.loginPillText}>{t('startLogIn')}</Text>
        </Pressable>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0f172a',
    justifyContent: 'space-between',
    paddingHorizontal: 24,
    paddingTop: 60,
    paddingBottom: 48,
  },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    width: '100%',
    zIndex: 10,
  },
  langPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.16)',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.28)',
  },
  langPillText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '600',
  },
  heroCenter: {
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: -20,
  },
  logoContainer: {
    width: 80,
    height: 80,
    borderRadius: 20,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.24,
    shadowRadius: 16,
    elevation: 8,
    overflow: 'hidden',
  },
  brandLogo: {
    width: 80,
    height: 80,
    borderRadius: 20,
  },
  brandWordmark: {
    color: '#ffffff',
    fontSize: 32,
    fontWeight: '700',
    letterSpacing: -0.6,
    marginBottom: 8,
  },
  brandTagline: {
    color: 'rgba(255, 255, 255, 0.88)',
    fontSize: 16,
    fontWeight: '500',
    letterSpacing: 0.1,
  },
  landingActions: {
    width: '100%',
    gap: 14,
  },
  signUpPill: {
    backgroundColor: '#ffffff',
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.16,
    shadowRadius: 10,
    elevation: 4,
  },
  signUpPillText: {
    color: '#1e1b4b',
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  loginPill: {
    backgroundColor: 'rgba(255, 255, 255, 0.18)',
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.2,
    borderColor: 'rgba(255, 255, 255, 0.38)',
  },
  loginPillText: {
    color: '#ffffff',
    fontSize: 17,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
})
