/**
 * Native Login Screen for STUVIN Mobile App
 *
 * Implements STUVIN clean Login design (per user specification & screenshot):
 * - Circular back button at top-left
 * - "Log In" header (clean typography, no brand logo)
 * - Email & Password inputs with eye toggle
 * - "Forgot password?" navigation link
 * - Sticky full-width "Log In" action button (brand purple)
 * - 2FA verification modal / challenge support
 * - Zero 'Powered by STUVIN' footer
 * - Multi-language support (VI / EN)
 */

import { useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { authService } from '../services/auth'
import { StuvinIcon } from '../components/StuvinIcon'
import { useLanguage } from '../i18n'

export interface LoginScreenProps {
  onLoginSuccess?: (() => void) | undefined
  onBack?: (() => void) | undefined
  onForgotPassword?: (() => void) | undefined
}

export function LoginScreen({
  onLoginSuccess,
  onBack,
  onForgotPassword,
}: LoginScreenProps) {
  const { t } = useLanguage()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [code, setCode] = useState('')
  const [challenge, setChallenge] = useState(false)
  const [backup, setBackup] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const busy = useRef(false)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      authService.cancelSignIn()
    }
  }, [])

  async function submit() {
    if (busy.current) return
    if (challenge ? !code.trim() : !email.trim() || !password) {
      setError(challenge ? t('errorMissingCode') : t('errorMissingEmailPass'))
      return
    }
    busy.current = true
    setLoading(true)
    setError(null)
    try {
      if (challenge) {
        await authService.verifySecondFactor(code, backup)
      } else {
        const result = await authService.signIn(email, password)
        if (!mounted.current) return
        setPassword('')
        if (result === 'TWO_FACTOR_REQUIRED') {
          setChallenge(true)
          return
        }
      }
      if (mounted.current) onLoginSuccess?.()
    } catch (failure) {
      if (mounted.current) {
        setError(
          failure instanceof Error ? failure.message : t('errorLoginFailed')
        )
      }
    } finally {
      busy.current = false
      if (mounted.current) setLoading(false)
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.keyboardContainer}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <StatusBar barStyle="dark-content" backgroundColor="#ffffff" />
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        {/* Top Header Row with Circular Back Button */}
        <View style={styles.topBar}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('back')}
            onPress={onBack}
            style={styles.circleBackBtn}
          >
            <StuvinIcon name="chevron-left" size={20} color="#0f172a" />
          </Pressable>
        </View>

        {/* Title */}
        <Text style={styles.title}>
          {challenge ? t('twoFactorTitle') : t('loginTitle')}
        </Text>
        {challenge && (
          <Text style={styles.subtitle}>{t('twoFactorSubtitle')}</Text>
        )}

        {/* Error message */}
        {error ? (
          <View style={styles.errorBox}>
            <Text accessibilityRole="alert" style={styles.errorText}>
              {error}
            </Text>
          </View>
        ) : null}

        {/* Form Fields */}
        {challenge ? (
          <View style={styles.formGroup}>
            <Text style={styles.label}>
              {backup ? t('twoFactorBackupLabel') : t('twoFactorCodeLabel')}
            </Text>
            <TextInput
              accessibilityLabel={backup ? 'Mã khôi phục' : 'Mã xác thực'}
              value={code}
              onChangeText={setCode}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType={backup ? 'default' : 'number-pad'}
              editable={!loading}
              secureTextEntry={backup}
              placeholder="123456"
              placeholderTextColor="#94a3b8"
              style={styles.input}
            />
            <Pressable
              disabled={loading}
              onPress={() => {
                setBackup(!backup)
                setCode('')
                setError(null)
              }}
              style={styles.link}
            >
              <Text style={styles.linkText}>
                {backup ? t('twoFactorUseTotp') : t('twoFactorUseBackup')}
              </Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.formGroup}>
            {/* Email Field */}
            <Text style={styles.label}>{t('emailLabel')}</Text>
            <TextInput
              accessibilityLabel="Email"
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              autoComplete="email"
              editable={!loading}
              placeholder={t('emailPlaceholder')}
              placeholderTextColor="#94a3b8"
              style={styles.input}
            />

            {/* Password Field */}
            <Text style={[styles.label, { marginTop: 18 }]}>
              {t('passwordLabel')}
            </Text>
            <View style={styles.passwordContainer}>
              <TextInput
                accessibilityLabel={t('passwordLabel')}
                value={password}
                onChangeText={setPassword}
                secureTextEntry={!showPassword}
                autoComplete="current-password"
                editable={!loading}
                placeholder={t('passwordPlaceholder')}
                placeholderTextColor="#94a3b8"
                style={styles.passwordInput}
              />
              <Pressable
                onPress={() => setShowPassword(!showPassword)}
                style={styles.eyeBtn}
                accessibilityLabel="Toggle password visibility"
              >
                <StuvinIcon
                  name={showPassword ? 'eyeslash' : 'eye'}
                  size={20}
                  color="#64748b"
                />
              </Pressable>
            </View>

            {/* Forgot password link */}
            <Pressable
              onPress={onForgotPassword}
              style={styles.forgotLinkContainer}
              accessibilityRole="button"
              accessibilityLabel={t('forgotPasswordLink')}
            >
              <Text style={styles.forgotLinkText}>
                {t('forgotPasswordLink')}
              </Text>
            </Pressable>
          </View>
        )}
      </ScrollView>

      {/* Sticky Bottom Action */}
      <View style={styles.bottomBar}>
        <Pressable
          accessibilityRole="button"
          disabled={loading}
          onPress={() => {
            void submit()
          }}
          style={[styles.submitBtn, { opacity: loading ? 0.75 : 1 }]}
        >
          {loading ? (
            <ActivityIndicator color="#ffffff" />
          ) : (
            <Text style={styles.submitBtnText}>
              {challenge ? t('twoFactorVerifyBtn') : t('loginButton')}
            </Text>
          )}
        </Pressable>

        {challenge && (
          <Pressable
            disabled={loading}
            onPress={() => {
              authService.cancelSignIn()
              setChallenge(false)
              setCode('')
              setError(null)
            }}
            style={styles.backToLoginBtn}
          >
            <Text style={styles.backToLoginText}>{t('twoFactorBack')}</Text>
          </Pressable>
        )}
      </View>
    </KeyboardAvoidingView>
  )
}

const styles = StyleSheet.create({
  keyboardContainer: {
    flex: 1,
    backgroundColor: '#ffffff',
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingTop: 54,
    paddingBottom: 24,
  },
  topBar: {
    marginBottom: 28,
  },
  circleBackBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
    elevation: 1,
  },
  title: {
    fontSize: 26,
    fontWeight: '700',
    color: '#0f172a',
    textAlign: 'center',
    marginBottom: 32,
    letterSpacing: -0.3,
  },
  subtitle: {
    fontSize: 14,
    color: '#64748b',
    textAlign: 'center',
    marginTop: -20,
    marginBottom: 24,
  },
  errorBox: {
    backgroundColor: '#fef2f2',
    borderWidth: 1,
    borderColor: '#fecaca',
    borderRadius: 10,
    padding: 12,
    marginBottom: 18,
  },
  errorText: {
    color: '#ef4444',
    fontSize: 13,
    textAlign: 'center',
    fontWeight: '500',
  },
  formGroup: {
    width: '100%',
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1e293b',
    marginBottom: 8,
  },
  input: {
    height: 50,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    paddingHorizontal: 16,
    fontSize: 15,
    color: '#0f172a',
  },
  passwordContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 50,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    paddingHorizontal: 16,
  },
  passwordInput: {
    flex: 1,
    height: 50,
    fontSize: 15,
    color: '#0f172a',
  },
  eyeBtn: {
    padding: 6,
  },
  forgotLinkContainer: {
    alignSelf: 'center',
    marginTop: 26,
    paddingVertical: 6,
  },
  forgotLinkText: {
    color: '#5b50e6',
    fontSize: 15,
    fontWeight: '600',
  },
  link: {
    marginTop: 14,
    alignSelf: 'center',
  },
  linkText: {
    color: '#5b50e6',
    fontSize: 14,
    fontWeight: '600',
  },
  bottomBar: {
    paddingHorizontal: 20,
    paddingBottom: Platform.OS === 'ios' ? 36 : 24,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    backgroundColor: '#ffffff',
  },
  submitBtn: {
    height: 52,
    backgroundColor: '#5b50e6',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitBtnText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '700',
  },
  backToLoginBtn: {
    marginTop: 10,
    alignItems: 'center',
    paddingVertical: 6,
  },
  backToLoginText: {
    color: '#64748b',
    fontSize: 14,
    fontWeight: '500',
  },
})
