/**
 * Native Forgot Password Screen for STUVIN Mobile App
 *
 * Implements STUVIN clean Forgot Password design (per user specification & screenshot):
 * - Circular back button at top-left
 * - "Forgot your password?" centered title
 * - Explanatory subtitle
 * - "Email *" input field
 * - Sticky full-width "Reset password" action button
 * - Real backend connection via authService.forgotPassword
 * - Zero 'Powered by STUVIN' footer
 * - Multi-language support (VI / EN)
 */

import { useState } from 'react'
import {
  ActivityIndicator,
  Alert,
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

export interface ForgotPasswordScreenProps {
  onBack: () => void
}

export function ForgotPasswordScreen({ onBack }: ForgotPasswordScreenProps) {
  const { t } = useLanguage()
  const [email, setEmail] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleResetPassword() {
    if (!email.trim()) {
      setError(t('resetErrorEmpty'))
      return
    }

    setLoading(true)
    setError(null)
    try {
      const result = await authService.forgotPassword(email)
      Alert.alert(
        t('resetSuccessTitle'),
        result.message || t('resetSuccessMessage'),
        [
          {
            text: t('ok'),
            onPress: onBack,
          },
        ]
      )
    } catch (failure) {
      setError(
        failure instanceof Error ? failure.message : t('errorLoginFailed')
      )
    } finally {
      setLoading(false)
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

        {/* Title & Subtitle */}
        <Text style={styles.title}>{t('forgotTitle')}</Text>
        <Text style={styles.subtitle}>{t('forgotSubtitle')}</Text>

        {/* Error message */}
        {error ? (
          <View style={styles.errorBox}>
            <Text accessibilityRole="alert" style={styles.errorText}>
              {error}
            </Text>
          </View>
        ) : null}

        {/* Email Input Field */}
        <View style={styles.formGroup}>
          <Text style={styles.label}>{t('forgotEmailLabel')}</Text>
          <TextInput
            accessibilityLabel="Email"
            value={email}
            onChangeText={(text) => {
              setEmail(text)
              if (error) setError(null)
            }}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
            autoComplete="email"
            editable={!loading}
            placeholder={t('emailPlaceholder')}
            placeholderTextColor="#94a3b8"
            style={styles.input}
          />
        </View>
      </ScrollView>

      {/* Sticky Bottom Action */}
      <View style={styles.bottomBar}>
        <Pressable
          accessibilityRole="button"
          disabled={loading}
          onPress={() => {
            void handleResetPassword()
          }}
          style={[styles.submitBtn, { opacity: loading ? 0.75 : 1 }]}
        >
          {loading ? (
            <ActivityIndicator color="#ffffff" />
          ) : (
            <Text style={styles.submitBtnText}>{t('resetPasswordBtn')}</Text>
          )}
        </Pressable>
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
    marginBottom: 24,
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
    fontSize: 24,
    fontWeight: '700',
    color: '#0f172a',
    textAlign: 'center',
    marginBottom: 12,
    letterSpacing: -0.3,
  },
  subtitle: {
    fontSize: 14,
    color: '#64748b',
    textAlign: 'center',
    lineHeight: 20,
    paddingHorizontal: 16,
    marginBottom: 32,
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
})
