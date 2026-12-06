import React, { createContext, useContext, useEffect, useState } from 'react'
import * as SecureStore from 'expo-secure-store'

export type Language = 'vi' | 'en'

const LANGUAGE_KEY = 'stuvin_app_language'

export const translations = {
  vi: {
    // Brand & Common
    brandName: 'STUVIN',
    tagline: 'Chuyển động. Kết nối. Truyền cảm hứng.',
    back: 'Quay lại',
    continue: 'Tiếp tục',
    next: 'Tiếp tục',
    verify: 'Xác thực',
    cancel: 'Hủy',
    save: 'Lưu',
    close: 'Đóng',
    ok: 'OK',
    error: 'Lỗi',
    success: 'Thành công',
    loading: 'Đang tải...',
    search: 'Tìm kiếm',

    // Start / Intro Screen
    startSignUp: 'Đăng ký',
    startLogIn: 'Đăng nhập',
    languageLabel: 'Ngôn ngữ',
    vietnamese: 'Tiếng Việt',
    english: 'English',

    // Login Screen
    loginTitle: 'Đăng nhập',
    emailLabel: 'Email',
    emailPlaceholder: 'email.cua.ban@domain.com',
    passwordLabel: 'Mật khẩu',
    passwordPlaceholder: '••••••••',
    forgotPasswordLink: 'Quên mật khẩu?',
    loginButton: 'Đăng nhập',
    loggingIn: 'Đang đăng nhập...',
    twoFactorTitle: 'Xác thực hai bước',
    twoFactorSubtitle: 'Nhập mã bảo mật để tiếp tục',
    twoFactorCodeLabel: 'Mã từ ứng dụng xác thực',
    twoFactorBackupLabel: 'Mã khôi phục dùng một lần',
    twoFactorVerifyBtn: 'Xác thực và đăng nhập',
    twoFactorUseBackup: 'Dùng mã khôi phục',
    twoFactorUseTotp: 'Dùng mã ứng dụng xác thực',
    twoFactorBack: 'Quay lại đăng nhập',
    errorMissingEmailPass: 'Vui lòng nhập email và mật khẩu.',
    errorMissingCode: 'Vui lòng nhập mã xác thực.',
    errorLoginFailed: 'Không thể đăng nhập. Vui lòng thử lại.',

    // Forgot Password Screen
    forgotTitle: 'Quên mật khẩu?',
    forgotSubtitle: 'Vui lòng nhập email đăng ký bên dưới để nhận hướng dẫn đặt lại mật khẩu',
    forgotEmailLabel: 'Email *',
    resetPasswordBtn: 'Đặt lại mật khẩu',
    resetSending: 'Đang gửi yêu cầu...',
    resetSuccessTitle: 'Đã gửi yêu cầu',
    resetSuccessMessage: 'Nếu email tồn tại trong hệ thống, hướng dẫn đặt lại mật khẩu đã được gửi tới hộp thư của bạn.',
    resetErrorEmpty: 'Vui lòng nhập địa chỉ email của bạn.',

    // Sign Up Screen
    signUpStep1Title: 'Nhập email của bạn',
    signUpStep1Subtitle: 'Chúng tôi sẽ gửi email xác nhận đến bạn',
    privacyPolicyAgree: 'Tôi đồng ý với Chính sách bảo mật',
    verifyEmailBtn: 'Xác thực email',
    verifyBtn: 'Xác thực',
    errorInvalidEmail: 'Vui lòng nhập địa chỉ email hợp lệ.',
    errorMustAgreePrivacy: 'Vui lòng đồng ý với Chính sách bảo mật.',

    signUpStep2Title: 'Xác thực email của bạn',
    signUpStep2Subtitle: 'Nhập mã gồm 5 chữ số được gửi tới',
    didntReceiveCode: 'Chưa nhận được mã?',
    resendCodeBtn: 'Gửi lại mã',
    resendCodeTimer: 'Gửi lại mã ({seconds}s)',
    sendingCode: 'Đang gửi mã...',
    verifyingCode: 'Đang xác thực...',
    codeResentSuccess: 'Đã gửi lại mã xác thực tới email của bạn.',

    signUpStep3Title: 'Nhập họ và tên',
    signUpStep3Subtitle: 'Thông tin của bạn luôn được bảo mật tuyệt đối',
    firstNameLabel: 'Tên',
    firstNamePlaceholder: 'Yến',
    lastNameLabel: 'Họ',
    lastNamePlaceholder: 'Nguyễn',
    errorNameRequired: 'Vui lòng nhập họ và tên của bạn.',

    signUpStep4Title: 'Nhập số điện thoại',
    signUpStep4Subtitle: 'Bạn có thể ẩn thông tin này trong hồ sơ sau',
    phoneNumberLabel: 'Số điện thoại',
    phonePlaceholder: '0903123456',
    createPasswordLabel: 'Mật khẩu',
    createPasswordPlaceholder: '••••••••',
    errorPhoneRequired: 'Vui lòng nhập số điện thoại hợp lệ.',
    errorPasswordRequired: 'Vui lòng tạo mật khẩu cho tài khoản (ít nhất 6 ký tự).',

    signUpStep5Welcome: 'Chào mừng,',
    signUpStep5Created: 'Tài khoản của bạn đã được tạo thành công',

    signUpStep6HostsTitle: 'Studio quanh bạn',
    signUpStep6SearchPlaceholder: 'Tìm kiếm studio theo tên...',
    selectedHostsCount: 'đã chọn',
    noHostsFound: 'Không tìm thấy studio nào phù hợp.',
    selectAtLeastOneHost: 'Vui lòng chọn ít nhất 1 studio để theo dõi.',

    signUpStep7Title: 'Chờ một chút...',
    signUpStep7Subtitle: 'Đang kết nối đến các studio',

    // Bottom Navigation Tabs
    tabHome: 'Trang chủ',
    tabFeed: 'Bảng tin',
    tabInbox: 'Hộp thư',
    tabAccount: 'Tài khoản',

    // Account & Profile Screen
    profileAccount: 'Tài khoản',
    profileMyMemberships: 'Gói hội viên của tôi',
    profileMyBookings: 'Lịch đặt của tôi',
    profilePurchasesOrders: 'Đơn hàng & Mua sắm',
    profileReferEarn: 'Giới thiệu & Nhận thưởng',
    profileFriendsReferred: 'Bạn bè đã giới thiệu',
    profileSettings: 'Cài đặt',
    profileNotifications: 'Thông báo',
    profileSupport: 'Hỗ trợ',
    profileAppSettings: 'Cài đặt ứng dụng',
    profileLanguage: 'Ngôn ngữ / Language',
    profileRequestDelete: 'Yêu cầu xóa tài khoản',
    profileLogout: 'Đăng xuất',
    selectLanguagePrompt: 'Chọn ngôn ngữ / Select Language',
  },
  en: {
    // Brand & Common
    brandName: 'STUVIN',
    tagline: 'Move. Connect. Inspire.',
    back: 'Back',
    continue: 'Continue',
    next: 'Next',
    verify: 'Verify',
    cancel: 'Cancel',
    save: 'Save',
    close: 'Close',
    ok: 'OK',
    error: 'Error',
    success: 'Success',
    loading: 'Loading...',
    search: 'Search',

    // Start / Intro Screen
    startSignUp: 'Sign Up',
    startLogIn: 'Log In',
    languageLabel: 'Language',
    vietnamese: 'Tiếng Việt',
    english: 'English',

    // Login Screen
    loginTitle: 'Log In',
    emailLabel: 'Email',
    emailPlaceholder: 'your.email@domain.com',
    passwordLabel: 'Password',
    passwordPlaceholder: '••••••••',
    forgotPasswordLink: 'Forgot password?',
    loginButton: 'Log In',
    loggingIn: 'Signing in...',
    twoFactorTitle: 'Two-Factor Authentication',
    twoFactorSubtitle: 'Enter security code to continue',
    twoFactorCodeLabel: 'Code from authenticator app',
    twoFactorBackupLabel: 'One-time backup code',
    twoFactorVerifyBtn: 'Verify and Log In',
    twoFactorUseBackup: 'Use backup code',
    twoFactorUseTotp: 'Use authenticator app',
    twoFactorBack: 'Back to log in',
    errorMissingEmailPass: 'Please enter your email and password.',
    errorMissingCode: 'Please enter the verification code.',
    errorLoginFailed: 'Could not log in. Please try again.',

    // Forgot Password Screen
    forgotTitle: 'Forgot your password?',
    forgotSubtitle: 'Please enter your registered email below to receive instructions for resetting your password',
    forgotEmailLabel: 'Email *',
    resetPasswordBtn: 'Reset password',
    resetSending: 'Sending request...',
    resetSuccessTitle: 'Request Sent',
    resetSuccessMessage: 'If your email is registered, instructions to reset your password have been sent to your inbox.',
    resetErrorEmpty: 'Please enter your email address.',

    // Sign Up Screen
    signUpStep1Title: 'Enter your email',
    signUpStep1Subtitle: "We'll send you an email to confirm it's you",
    privacyPolicyAgree: 'I agree with the Privacy Policy',
    verifyEmailBtn: 'Verify email',
    verifyBtn: 'Verify',
    errorInvalidEmail: 'Please enter a valid email address.',
    errorMustAgreePrivacy: 'Please agree with the Privacy Policy to proceed.',

    signUpStep2Title: 'Verify your email',
    signUpStep2Subtitle: 'Enter the 5-digit code sent to',
    didntReceiveCode: "Didn't receive a code?",
    resendCodeBtn: 'Resend code',
    resendCodeTimer: 'Resend code ({seconds}s)',
    sendingCode: 'Sending code...',
    verifyingCode: 'Verifying...',
    codeResentSuccess: 'Verification code has been resent to your email.',

    signUpStep3Title: 'Enter your name',
    signUpStep3Subtitle: 'Your information will be kept safe & secure',
    firstNameLabel: 'First name',
    firstNamePlaceholder: 'John',
    lastNameLabel: 'Last name',
    lastNamePlaceholder: 'Doe',
    errorNameRequired: 'Please enter both your first and last name.',

    signUpStep4Title: 'Enter your phone number',
    signUpStep4Subtitle: 'You can hide this from your profile later',
    phoneNumberLabel: 'Phone number',
    phonePlaceholder: '(111)-111-1111',
    createPasswordLabel: 'Password',
    createPasswordPlaceholder: '••••••••',
    errorPhoneRequired: 'Please enter a valid phone number.',
    errorPasswordRequired: 'Please create a password for your account (minimum 6 characters).',

    signUpStep5Welcome: 'Welcome,',
    signUpStep5Created: 'Your account is created',

    signUpStep6HostsTitle: 'Hosts around you',
    signUpStep6SearchPlaceholder: 'Search hosts by name...',
    selectedHostsCount: 'selected',
    noHostsFound: 'No matching hosts found.',
    selectAtLeastOneHost: 'Please select at least 1 host to connect with.',

    signUpStep7Title: 'Just a second...',
    signUpStep7Subtitle: 'Making connections to hosts',

    // Bottom Navigation Tabs
    tabHome: 'Home',
    tabFeed: 'Feed',
    tabInbox: 'Inbox',
    tabAccount: 'Account',

    // Account & Profile Screen
    profileAccount: 'Account',
    profileMyMemberships: 'My memberships',
    profileMyBookings: 'My bookings',
    profilePurchasesOrders: 'Purchases & Orders',
    profileReferEarn: 'Refer & Earn',
    profileFriendsReferred: "Friends you've referred",
    profileSettings: 'Settings',
    profileNotifications: 'Notifications',
    profileSupport: 'Support',
    profileAppSettings: 'App settings',
    profileLanguage: 'Language / Ngôn ngữ',
    profileRequestDelete: 'Request account deletion',
    profileLogout: 'Log out',
    selectLanguagePrompt: 'Select Language / Chọn ngôn ngữ',
  },
} as const

export type TranslationKey = keyof typeof translations['vi']

interface LanguageContextType {
  language: Language
  setLanguage: (lang: Language) => Promise<void>
  t: (key: TranslationKey, params?: Record<string, string | number>) => string
}

const LanguageContext = createContext<LanguageContextType>({
  language: 'vi',
  setLanguage: async () => {},
  t: (key) => translations.vi[key] ?? key,
})

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguageState] = useState<Language>('vi')

  useEffect(() => {
    let mounted = true
    async function loadSavedLanguage() {
      try {
        const saved = await SecureStore.getItemAsync(LANGUAGE_KEY)
        if (mounted && (saved === 'vi' || saved === 'en')) {
          setLanguageState(saved)
        }
      } catch {
        // Fallback to default 'vi'
      }
    }
    void loadSavedLanguage()
    return () => {
      mounted = false
    }
  }, [])

  async function setLanguage(lang: Language) {
    setLanguageState(lang)
    try {
      await SecureStore.setItemAsync(LANGUAGE_KEY, lang)
    } catch {
      // Ignore storage errors on tests / restricted runtimes
    }
  }

  function t(key: TranslationKey, params?: Record<string, string | number>): string {
    const dict = translations[language] || translations.vi
    let value = dict[key] || translations.vi[key] || key
    if (params) {
      for (const [k, v] of Object.entries(params)) {
        value = value.replace(new RegExp(`\\{${k}\\}`, 'g'), String(v)) as any
      }
    }
    return value
  }

  return (
    <LanguageContext.Provider value={{ language, setLanguage, t }}>
      {children}
    </LanguageContext.Provider>
  )
}

export function useLanguage(): LanguageContextType {
  return useContext(LanguageContext)
}
