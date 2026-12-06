'use client'

import React, { useState, useEffect } from 'react'
import Image from 'next/image'
import { useSearchParams } from 'next/navigation'
import { useLocale } from 'next-intl'
import {
  Sparkle,
  ArrowRight,
  CheckCircle,
  Gift,
  Check,
  PaperPlaneRight,
  CircleNotch,
} from '@phosphor-icons/react'
import { PublicNavbar } from '@/components/marketing/navbar'
import { PublicFooter } from '@/components/marketing/footer'
import { PublicPreFooterCTA } from '@/components/marketing/pre-footer-cta'

export function ReferralClient() {
  const locale = useLocale()
  const isVi = locale === 'vi'
  const searchParams = useSearchParams()
  const refParam = searchParams.get('ref') || searchParams.get('studio') || ''

  // Form State
  const [formData, setFormData] = useState({
    referralFirstName: '',
    referralLastName: '',
    referralEmail: '',
    referralPhone: '',
    referralStudioName: '',
    referralLocation: '',
    referrerName: '',
    referrerEmail: '',
    referrerStudioName: refParam || '',
  })

  useEffect(() => {
    if (refParam) {
      setFormData((prev) => ({
        ...prev,
        referrerStudioName: prev.referrerStudioName || refParam,
      }))
    }
  }, [refParam])

  const [loading, setLoading] = useState(false)
  const [submitted, setSubmitted] = useState(false)
  const [submittedCode, setSubmittedCode] = useState<string | null>(null)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target
    setFormData((prev) => ({ ...prev, [name]: value }))
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMessage(null)
    setLoading(true)

    try {
      const res = await fetch('/api/referral', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(formData),
      })

      const data = await res.json()

      if (!res.ok) {
        throw new Error(data.error || 'Có lỗi xảy ra khi gửi thông tin.')
      }

      if (data.referralCode) {
        setSubmittedCode(data.referralCode)
      }
      setSubmitted(true)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Có lỗi xảy ra, vui lòng thử lại sau.'
      setErrorMessage(msg)
    } finally {
      setLoading(false)
    }
  }

  const handleReset = () => {
    setFormData({
      referralFirstName: '',
      referralLastName: '',
      referralEmail: '',
      referralPhone: '',
      referralStudioName: '',
      referralLocation: '',
      referrerName: '',
      referrerEmail: '',
      referrerStudioName: '',
    })
    setSubmitted(false)
    setSubmittedCode(null)
    setErrorMessage(null)
  }

  const steps = [
    {
      step: '01',
      title: isVi ? '01 Điền form giới thiệu' : '01 Fill the form',
      desc: isVi
        ? 'Điền thông tin chi tiết về studio bạn muốn giới thiệu và thông tin studio của bạn vào biểu mẫu bên dưới.'
        : 'Fill in the form with details about the studio you want to refer and your own studio info.',
      image: '/images/2-laptop-phone.jpg',
      alt: 'Chủ studio điền biểu mẫu giới thiệu trên máy tính',
    },
    {
      step: '02',
      title: isVi ? '02 STUVIN liên hệ & demo' : '02 We reach out',
      desc: isVi
        ? 'Đội ngũ chuyên gia STUVIN sẽ chủ động liên hệ, tổ chức buổi trải nghiệm trực tiếp và tư vấn giải pháp phù hợp nhất.'
        : 'Our solutions team reaches out to arrange a tailored demo and walk them through the STUVIN platform.',
      image: '/images/10-expert-advice.jpg',
      alt: 'Chuyên gia STUVIN liên hệ và demo giải pháp cho studio',
    },
    {
      step: '03',
      title: isVi ? '03 Cả hai cùng nhận thưởng' : '03 You both earn',
      desc: isVi
        ? 'Khi studio được giới thiệu đăng ký kích hoạt gói thành công, bạn được tặng ngay 2 tháng sử dụng miễn phí và họ cũng nhận được 3 tháng ưu đãi!'
        : 'Once they sign up, 2 months free subscription are credited to your account, and your referral receives 3 months free as well!',
      image: '/images/8-stretch-connect.jpg',
      alt: 'Hai bên studio cùng nhận tháng sử dụng miễn phí và phát triển',
    },
  ]

  return (
    <div style={{ backgroundColor: '#0F172A', minHeight: '100vh', color: '#0F172A' }}>
      <PublicNavbar />

      {/* UPPER CURTAIN SHEET */}
      <div
        id="curtain-upper"
        style={{
          position: 'relative',
          zIndex: 10,
          backgroundColor: '#FFFFFF',
          borderBottomLeftRadius: '44px',
          borderBottomRightRadius: '44px',
          boxShadow: '0 32px 64px -16px rgba(0, 0, 0, 0.45)',
        }}
      >
        <main style={{ paddingTop: '140px', paddingBottom: '120px' }}>
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-24">

            {/* ================================================================= */}
            {/* 1. HERO SECTION                                                   */}
            {/* ================================================================= */}
            <div className="text-center max-w-3xl mx-auto space-y-6">
              <div
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                  padding: '6px 14px',
                  borderRadius: '9999px',
                  backgroundColor: '#F0FDFA',
                  border: '1px solid #CCFBF1',
                  color: '#0D9488',
                  fontSize: '12px',
                  fontWeight: 800,
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                  fontFamily: 'var(--font-inter)',
                }}
              >
                <Sparkle size={14} weight="fill" />
                <span>{isVi ? 'CHƯƠNG TRÌNH GIỚI THIỆU STUDIO' : 'STUDIO REFERRAL PROGRAM'}</span>
              </div>

              <h1
                style={{
                  fontFamily: 'var(--font-manrope)',
                  fontSize: 'clamp(36px, 5vw, 56px)',
                  fontWeight: 800,
                  color: '#0F172A',
                  lineHeight: 1.15,
                  letterSpacing: '-0.03em',
                }}
              >
                {isVi ? (
                  <>
                    Giới thiệu studio.{' '}
                    <span
                      style={{
                        background: 'linear-gradient(135deg, #0D9488 0%, #2DD4BF 100%)',
                        WebkitBackgroundClip: 'text',
                        WebkitTextFillColor: 'transparent',
                      }}
                    >
                      Nhận ngay 2 tháng miễn phí.
                    </span>
                  </>
                ) : (
                  <>
                    Refer a studio.{' '}
                    <span
                      style={{
                        background: 'linear-gradient(135deg, #0D9488 0%, #2DD4BF 100%)',
                        WebkitBackgroundClip: 'text',
                        WebkitTextFillColor: 'transparent',
                      }}
                    >
                      Earn two months free.
                    </span>
                  </>
                )}
              </h1>

              <p
                style={{
                  fontSize: '18px',
                  lineHeight: 1.65,
                  color: '#475569',
                  fontFamily: 'var(--font-inter)',
                  fontWeight: 400,
                  maxWidth: '680px',
                  margin: '0 auto',
                }}
              >
                {isVi
                  ? 'Nếu STUVIN đang hỗ trợ đắc lực cho studio của bạn, chắc hẳn bạn cũng quen những người bạn chủ studio khác đang cần cùng giải pháp. Hãy giới thiệu họ — chúng tôi sẽ trao quà cho cả hai bên.'
                  : "If STUVIN is a good fit for your studio, you know another owner who'd benefit from the same thing. Refer them and we'll reward you both."}
              </p>

              <div className="pt-2 flex items-center justify-center">
                <a
                  href="#referral-form"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '8px',
                    padding: '14px 36px',
                    backgroundColor: '#0D9488',
                    color: '#FFFFFF',
                    borderRadius: '9999px',
                    fontSize: '15px',
                    fontWeight: 700,
                    textDecoration: 'none',
                    boxShadow: '0 4px 16px rgba(13, 148, 136, 0.35)',
                    transition: 'all 0.2s ease',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor = '#0F766E'
                    e.currentTarget.style.transform = 'translateY(-2px)'
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = '#0D9488'
                    e.currentTarget.style.transform = 'none'
                  }}
                >
                  <span>{isVi ? 'Giới thiệu studio ngay' : 'Refer a customer'}</span>
                  <ArrowRight size={18} weight="bold" />
                </a>
              </div>
            </div>

            {/* ================================================================= */}
            {/* 2. HOW DOES IT WORK? (3-STEP CARDS WITH IMAGES)                   */}
            {/* ================================================================= */}
            <div className="space-y-8">
              <h2
                style={{
                  fontFamily: 'var(--font-manrope)',
                  fontSize: 'clamp(28px, 3.5vw, 36px)',
                  fontWeight: 800,
                  color: '#0F172A',
                  letterSpacing: '-0.025em',
                }}
              >
                {isVi ? 'Cách thức hoạt động' : 'How does it work?'}
              </h2>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
                {steps.map((item, idx) => (
                  <div
                    key={idx}
                    style={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #E2E8F0',
                      borderRadius: '24px',
                      overflow: 'hidden',
                      boxShadow: '0 4px 20px -2px rgba(15, 23, 42, 0.05)',
                      transition: 'transform 200ms ease, box-shadow 200ms ease',
                      display: 'flex',
                      flexDirection: 'column',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.transform = 'translateY(-4px)'
                      e.currentTarget.style.boxShadow = '0 16px 32px -4px rgba(15, 23, 42, 0.1)'
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.transform = 'none'
                      e.currentTarget.style.boxShadow = '0 4px 20px -2px rgba(15, 23, 42, 0.05)'
                    }}
                  >
                    {/* Top Photo */}
                    <div style={{ position: 'relative', width: '100%', height: '210px', backgroundColor: '#F1F5F9' }}>
                      <Image
                        src={item.image}
                        alt={item.alt}
                        fill
                        sizes="(max-width: 768px) 100vw, 33vw"
                        style={{ objectFit: 'cover' }}
                      />
                    </div>

                    {/* Content */}
                    <div style={{ padding: '28px 24px', flex: 1, display: 'flex', flexDirection: 'column' }}>
                      <h3
                        style={{
                          fontFamily: 'var(--font-manrope)',
                          fontSize: '20px',
                          fontWeight: 800,
                          color: '#0F172A',
                          marginBottom: '10px',
                        }}
                      >
                        {item.title}
                      </h3>
                      <p
                        style={{
                          fontSize: '14px',
                          color: '#64748B',
                          lineHeight: 1.6,
                          margin: 0,
                          fontFamily: 'var(--font-inter)',
                        }}
                      >
                        {item.desc}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* ================================================================= */}
            {/* 3. WHAT YOU GET FOR REFERRING (2 BENEFIT COMPARISON CARDS)        */}
            {/* ================================================================= */}
            <div className="space-y-8">
              <h2
                style={{
                  fontFamily: 'var(--font-manrope)',
                  fontSize: 'clamp(28px, 3.5vw, 36px)',
                  fontWeight: 800,
                  color: '#0F172A',
                  letterSpacing: '-0.025em',
                }}
              >
                {isVi ? 'Quyền lợi khi giới thiệu' : 'What you get for referring'}
              </h2>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                {/* Card 1: For You */}
                <div
                  style={{
                    backgroundColor: '#FFFFFF',
                    border: '1px solid #E2E8F0',
                    borderRadius: '24px',
                    padding: '36px 32px',
                    boxShadow: '0 4px 20px -2px rgba(15, 23, 42, 0.05)',
                    transition: 'transform 200ms ease, box-shadow 200ms ease',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.transform = 'translateY(-3px)'
                    e.currentTarget.style.boxShadow = '0 12px 28px -4px rgba(15, 23, 42, 0.08)'
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.transform = 'none'
                    e.currentTarget.style.boxShadow = '0 4px 20px -2px rgba(15, 23, 42, 0.05)'
                  }}
                >
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '4px 14px',
                      borderRadius: '9999px',
                      backgroundColor: '#F0FDFA',
                      border: '1px solid #99F6E4',
                      color: '#0D9488',
                      fontSize: '13px',
                      fontWeight: 700,
                      fontFamily: 'var(--font-inter)',
                    }}
                  >
                    <Check size={14} weight="bold" />
                    <span>{isVi ? 'Dành cho bạn' : 'For you'}</span>
                  </div>

                  <div
                    style={{
                      fontFamily: 'var(--font-manrope)',
                      fontSize: 'clamp(32px, 4vw, 42px)',
                      fontWeight: 800,
                      color: '#0F172A',
                      marginTop: '16px',
                      marginBottom: '8px',
                      letterSpacing: '-0.03em',
                    }}
                  >
                    {isVi ? '2 tháng miễn phí' : '2 months free'}
                  </div>

                  <p
                    style={{
                      fontSize: '15px',
                      color: '#64748B',
                      lineHeight: 1.6,
                      margin: 0,
                      fontFamily: 'var(--font-inter)',
                    }}
                  >
                    {isVi
                      ? 'Được cộng trực tiếp vào thời hạn gói dịch vụ studio của bạn ngay khi đối tác kích hoạt thành công.'
                      : 'credited to your account once your referral signs up.'}
                  </p>
                </div>

                {/* Card 2: For The Studio You Refer */}
                <div
                  style={{
                    backgroundColor: '#FFFFFF',
                    border: '1px solid #E2E8F0',
                    borderRadius: '24px',
                    padding: '36px 32px',
                    boxShadow: '0 4px 20px -2px rgba(15, 23, 42, 0.05)',
                    transition: 'transform 200ms ease, box-shadow 200ms ease',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.transform = 'translateY(-3px)'
                    e.currentTarget.style.boxShadow = '0 12px 28px -4px rgba(15, 23, 42, 0.08)'
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.transform = 'none'
                    e.currentTarget.style.boxShadow = '0 4px 20px -2px rgba(15, 23, 42, 0.05)'
                  }}
                >
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '4px 14px',
                      borderRadius: '9999px',
                      backgroundColor: '#F0FDFA',
                      border: '1px solid #99F6E4',
                      color: '#0D9488',
                      fontSize: '13px',
                      fontWeight: 700,
                      fontFamily: 'var(--font-inter)',
                    }}
                  >
                    <Gift size={14} weight="fill" />
                    <span>{isVi ? 'Dành cho studio được bạn giới thiệu' : 'For the studio you refer'}</span>
                  </div>

                  <div
                    style={{
                      fontFamily: 'var(--font-manrope)',
                      fontSize: 'clamp(32px, 4vw, 42px)',
                      fontWeight: 800,
                      color: '#0F172A',
                      marginTop: '16px',
                      marginBottom: '8px',
                      letterSpacing: '-0.03em',
                    }}
                  >
                    {isVi ? '3 tháng miễn phí' : '3 months free'}
                  </div>

                  <p
                    style={{
                      fontSize: '15px',
                      color: '#64748B',
                      lineHeight: 1.6,
                      margin: 0,
                      fontFamily: 'var(--font-inter)',
                    }}
                  >
                    {isVi
                      ? 'Áp dụng tặng thêm trực tiếp vào gói thuê bao STUVIN khi họ bắt đầu kích hoạt tài khoản chính thức.'
                      : 'applied when they start their new STUVIN subscription.'}
                  </p>
                </div>
              </div>
            </div>

            {/* ================================================================= */}
            {/* 4. GOT SOMEONE IN MIND? (TWO-COLUMN FORM SECTION)                */}
            {/* ================================================================= */}
            <div id="referral-form" className="scroll-mt-28">
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-start">
                
                {/* Left Column: Heading & Trust Highlights */}
                <div className="lg:col-span-5 space-y-6">
                  <div className="space-y-3">
                    <h2
                      style={{
                        fontFamily: 'var(--font-manrope)',
                        fontSize: 'clamp(28px, 3.5vw, 40px)',
                        fontWeight: 800,
                        color: '#0F172A',
                        lineHeight: 1.2,
                        letterSpacing: '-0.025em',
                      }}
                    >
                      {isVi ? 'Bạn đã có studio muốn giới thiệu?' : 'Got someone in mind?'}
                    </h2>
                    <p
                      style={{
                        fontSize: '16px',
                        color: '#64748B',
                        lineHeight: 1.65,
                        fontFamily: 'var(--font-inter)',
                      }}
                    >
                      {isVi
                        ? 'Hãy chia sẻ với chúng tôi thông tin studio bạn muốn giới thiệu tới STUVIN. Chúng tôi sẽ kết nối chu đáo và hỗ trợ họ tốt nhất.'
                        : "Tell us about the studio you'd like to refer to STUVIN."}
                    </p>
                  </div>

                  {/* Trust Reassurance Points */}
                  <div className="pt-4 space-y-4">
                    <div className="flex items-start gap-3">
                      <div
                        style={{
                          width: '24px',
                          height: '24px',
                          borderRadius: '50%',
                          backgroundColor: '#F0FDFA',
                          color: '#0D9488',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                          marginTop: '2px',
                        }}
                      >
                        <Check size={14} weight="bold" />
                      </div>
                      <div>
                        <div style={{ fontSize: '15px', fontWeight: 700, color: '#0F172A', fontFamily: 'var(--font-manrope)' }}>
                          {isVi ? 'Không giới hạn số lượt giới thiệu' : 'No limit on referrals'}
                        </div>
                        <div style={{ fontSize: '14px', color: '#64748B', lineHeight: 1.5 }}>
                          {isVi
                            ? 'Giới thiệu bao nhiêu studio, nhận tương ứng bấy nhiêu tháng miễn phí tích lũy.'
                            : 'Refer 3 studios to get 6 months free, or 6 studios to get a full year free.'}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-start gap-3">
                      <div
                        style={{
                          width: '24px',
                          height: '24px',
                          borderRadius: '50%',
                          backgroundColor: '#F0FDFA',
                          color: '#0D9488',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                          marginTop: '2px',
                        }}
                      >
                        <Check size={14} weight="bold" />
                      </div>
                      <div>
                        <div style={{ fontSize: '15px', fontWeight: 700, color: '#0F172A', fontFamily: 'var(--font-manrope)' }}>
                          {isVi ? 'Ghi nhận & cộng dồn tự động' : 'Automatic credit addition'}
                        </div>
                        <div style={{ fontSize: '14px', color: '#64748B', lineHeight: 1.5 }}>
                          {isVi
                            ? 'Thời gian miễn phí được nối tiếp tự động vào chu kỳ thanh toán tiếp theo của studio bạn.'
                            : 'Extra free months are automatically attached to your upcoming billing cycles.'}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-start gap-3">
                      <div
                        style={{
                          width: '24px',
                          height: '24px',
                          borderRadius: '50%',
                          backgroundColor: '#F0FDFA',
                          color: '#0D9488',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                          marginTop: '2px',
                        }}
                      >
                        <Check size={14} weight="bold" />
                      </div>
                      <div>
                        <div style={{ fontSize: '15px', fontWeight: 700, color: '#0F172A', fontFamily: 'var(--font-manrope)' }}>
                          {isVi ? 'Chuyển đổi dữ liệu trọn gói 100%' : 'Full migration & onboarding'}
                        </div>
                        <div style={{ fontSize: '14px', color: '#64748B', lineHeight: 1.5 }}>
                          {isVi
                            ? 'Chuyên gia STUVIN hỗ trợ chuyển đổi dữ liệu và đào tạo nhân sự hoàn toàn miễn phí cho đối tác của bạn.'
                            : 'We handle data migration and staff onboarding free of charge for your friend.'}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Right Column: Referral Form */}
                <div className="lg:col-span-7">
                  <div
                    style={{
                      backgroundColor: '#FFFFFF',
                      border: '1px solid #E2E8F0',
                      borderRadius: '24px',
                      padding: '36px',
                      boxShadow: '0 8px 30px -4px rgba(15, 23, 42, 0.08)',
                    }}
                  >
                    {submitted ? (
                      <div className="text-center py-10 space-y-6">
                        <div
                          style={{
                            width: '64px',
                            height: '64px',
                            borderRadius: '50%',
                            backgroundColor: '#F0FDFA',
                            color: '#0D9488',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            margin: '0 auto',
                          }}
                        >
                          <CheckCircle size={40} weight="fill" />
                        </div>
                        <div className="space-y-2">
                          <h3
                            style={{
                              fontFamily: 'var(--font-manrope)',
                              fontSize: '24px',
                              fontWeight: 800,
                              color: '#0F172A',
                            }}
                          >
                            {isVi ? 'Cảm ơn bạn đã gửi lời giới thiệu!' : 'Thank you for your referral!'}
                          </h3>
                          <p
                            style={{
                              fontSize: '15px',
                              color: '#64748B',
                              lineHeight: 1.6,
                              maxWidth: '460px',
                              margin: '0 auto',
                            }}
                          >
                            {isVi
                              ? 'Đội ngũ chuyên gia STUVIN sẽ chủ động kết nối với studio trong vòng 24 giờ làm việc. Ngay khi studio kích hoạt, 2 tháng miễn phí sẽ được tự động cộng vào tài khoản của bạn.'
                              : 'Our team will reach out to your referred studio within 24 business hours. Once they activate, 2 free months will be credited directly to your account.'}
                          </p>
                          {submittedCode && (
                            <div
                              style={{
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '8px',
                                padding: '8px 16px',
                                backgroundColor: '#F0FDFA',
                                border: '1px solid #99F6E4',
                                borderRadius: '10px',
                                marginTop: '12px',
                              }}
                            >
                              <span style={{ fontSize: '13px', color: '#0F766E', fontWeight: 600 }}>
                                {isVi ? 'Mã ghi nhận hồ sơ:' : 'Reference Code:'}
                              </span>
                              <span
                                style={{
                                  fontFamily: 'var(--font-mono), monospace',
                                  fontSize: '14px',
                                  fontWeight: 800,
                                  color: '#0D9488',
                                }}
                              >
                                {submittedCode}
                              </span>
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={handleReset}
                          style={{
                            padding: '12px 28px',
                            borderRadius: '12px',
                            backgroundColor: '#F1F5F9',
                            color: '#0F172A',
                            fontWeight: 700,
                            fontSize: '14px',
                            border: 'none',
                            cursor: 'pointer',
                            transition: 'background-color 0.2s ease',
                          }}
                          onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#E2E8F0')}
                          onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = '#F1F5F9')}
                        >
                          {isVi ? 'Giới thiệu thêm studio khác' : 'Refer another studio'}
                        </button>
                      </div>
                    ) : (
                      <form onSubmit={handleSubmit} className="space-y-5">
                        {errorMessage && (
                          <div
                            style={{
                              padding: '12px 16px',
                              borderRadius: '12px',
                              backgroundColor: '#FEF2F2',
                              border: '1px solid #FECACA',
                              color: '#DC2626',
                              fontSize: '14px',
                            }}
                          >
                            {errorMessage}
                          </div>
                        )}

                        {/* Referral Name: First & Last */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div className="space-y-1.5">
                            <label
                              htmlFor="referralFirstName"
                              style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155' }}
                            >
                              {isVi ? 'Tên người được giới thiệu *' : "Referral's First Name *"}
                            </label>
                            <input
                              id="referralFirstName"
                              name="referralFirstName"
                              type="text"
                              required
                              value={formData.referralFirstName}
                              onChange={handleInputChange}
                              placeholder={isVi ? 'VD: Phương' : 'e.g. Sarah'}
                              className="w-full px-3.5 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:bg-white focus:border-teal-600 focus:ring-1 focus:ring-teal-600 outline-none transition-all placeholder:text-slate-400"
                            />
                          </div>

                          <div className="space-y-1.5">
                            <label
                              htmlFor="referralLastName"
                              style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155' }}
                            >
                              {isVi ? 'Họ người được giới thiệu *' : "Referral's Last Name *"}
                            </label>
                            <input
                              id="referralLastName"
                              name="referralLastName"
                              type="text"
                              required
                              value={formData.referralLastName}
                              onChange={handleInputChange}
                              placeholder={isVi ? 'VD: Nguyễn' : 'e.g. Jenkins'}
                              className="w-full px-3.5 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:bg-white focus:border-teal-600 focus:ring-1 focus:ring-teal-600 outline-none transition-all placeholder:text-slate-400"
                            />
                          </div>
                        </div>

                        {/* Referral Email */}
                        <div className="space-y-1.5">
                          <label
                            htmlFor="referralEmail"
                            style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155' }}
                          >
                            {isVi ? 'Email người được giới thiệu *' : "Referral's Email *"}
                          </label>
                          <input
                            id="referralEmail"
                            name="referralEmail"
                            type="email"
                            required
                            value={formData.referralEmail}
                            onChange={handleInputChange}
                            placeholder={isVi ? 'VD: phuong@yogastudio.vn' : 'e.g. sarah@boutiquepilates.com'}
                            className="w-full px-3.5 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:bg-white focus:border-teal-600 focus:ring-1 focus:ring-teal-600 outline-none transition-all placeholder:text-slate-400"
                          />
                        </div>

                        {/* Referral Phone */}
                        <div className="space-y-1.5">
                          <label
                            htmlFor="referralPhone"
                            style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155' }}
                          >
                            {isVi ? 'Số điện thoại người được giới thiệu *' : "Referral's Phone number *"}
                          </label>
                          <input
                            id="referralPhone"
                            name="referralPhone"
                            type="tel"
                            required
                            value={formData.referralPhone}
                            onChange={handleInputChange}
                            placeholder={isVi ? 'VD: 0912 345 678' : 'e.g. +1 555 123 4567'}
                            className="w-full px-3.5 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:bg-white focus:border-teal-600 focus:ring-1 focus:ring-teal-600 outline-none transition-all placeholder:text-slate-400"
                          />
                        </div>

                        {/* Referral Studio / Company */}
                        <div className="space-y-1.5">
                          <label
                            htmlFor="referralStudioName"
                            style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155' }}
                          >
                            {isVi ? 'Tên Studio / Thương hiệu được giới thiệu *' : "Referral's Company / Studio name *"}
                          </label>
                          <input
                            id="referralStudioName"
                            name="referralStudioName"
                            type="text"
                            required
                            value={formData.referralStudioName}
                            onChange={handleInputChange}
                            placeholder={isVi ? 'VD: Lumina Pilates Studio' : 'e.g. Lumina Reformer Studio'}
                            className="w-full px-3.5 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:bg-white focus:border-teal-600 focus:ring-1 focus:ring-teal-600 outline-none transition-all placeholder:text-slate-400"
                          />
                        </div>

                        {/* Referral City / Location */}
                        <div className="space-y-1.5">
                          <label
                            htmlFor="referralLocation"
                            style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155' }}
                          >
                            {isVi ? 'Khu vực / Tỉnh thành của Studio *' : "Referral's City / Location *"}
                          </label>
                          <input
                            id="referralLocation"
                            name="referralLocation"
                            type="text"
                            required
                            value={formData.referralLocation}
                            onChange={handleInputChange}
                            placeholder={isVi ? 'VD: Quận 1, TP. Hồ Chí Minh' : 'e.g. Austin, TX or Singapore'}
                            className="w-full px-3.5 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:bg-white focus:border-teal-600 focus:ring-1 focus:ring-teal-600 outline-none transition-all placeholder:text-slate-400"
                          />
                        </div>

                        {/* Divider for Your Information */}
                        <div className="pt-2">
                          <div
                            style={{
                              borderTop: '1px dashed #CBD5E1',
                              margin: '12px 0 16px 0',
                              position: 'relative',
                              textAlign: 'center',
                            }}
                          >
                            <span
                              style={{
                                position: 'relative',
                                top: '-10px',
                                backgroundColor: '#FFFFFF',
                                padding: '0 12px',
                                fontSize: '12px',
                                fontWeight: 700,
                                color: '#64748B',
                                textTransform: 'uppercase',
                                letterSpacing: '0.05em',
                              }}
                            >
                              {isVi ? 'Thông tin của bạn (Người giới thiệu)' : 'Your Information (Referrer)'}
                            </span>
                          </div>
                        </div>

                        {/* Referrer Name & Email */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                          <div className="space-y-1.5">
                            <label
                              htmlFor="referrerName"
                              style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155' }}
                            >
                              {isVi ? 'Họ và tên của bạn *' : 'Your Name *'}
                            </label>
                            <input
                              id="referrerName"
                              name="referrerName"
                              type="text"
                              required
                              value={formData.referrerName}
                              onChange={handleInputChange}
                              placeholder={isVi ? 'VD: Trần Hoàng' : 'e.g. Alex Rivera'}
                              className="w-full px-3.5 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:bg-white focus:border-teal-600 focus:ring-1 focus:ring-teal-600 outline-none transition-all placeholder:text-slate-400"
                            />
                          </div>

                          <div className="space-y-1.5">
                            <label
                              htmlFor="referrerEmail"
                              style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155' }}
                            >
                              {isVi ? 'Email của bạn *' : 'Your Email *'}
                            </label>
                            <input
                              id="referrerEmail"
                              name="referrerEmail"
                              type="email"
                              required
                              value={formData.referrerEmail}
                              onChange={handleInputChange}
                              placeholder={isVi ? 'VD: hoang@flowyoga.vn' : 'e.g. alex@flowfitness.com'}
                              className="w-full px-3.5 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:bg-white focus:border-teal-600 focus:ring-1 focus:ring-teal-600 outline-none transition-all placeholder:text-slate-400"
                            />
                          </div>
                        </div>

                        {/* Referrer Studio Name */}
                        <div className="space-y-1.5">
                          <label
                            htmlFor="referrerStudioName"
                            style={{ display: 'block', fontSize: '13px', fontWeight: 600, color: '#334155' }}
                          >
                            {isVi ? 'Tên Studio của bạn *' : 'Your Business / Studio Name *'}
                          </label>
                          <input
                            id="referrerStudioName"
                            name="referrerStudioName"
                            type="text"
                            required
                            value={formData.referrerStudioName}
                            onChange={handleInputChange}
                            placeholder={isVi ? 'VD: Flow Yoga Space' : 'e.g. Flow Reformer Club'}
                            className="w-full px-3.5 py-3 rounded-xl border border-slate-200 bg-slate-50 text-sm text-slate-900 focus:bg-white focus:border-teal-600 focus:ring-1 focus:ring-teal-600 outline-none transition-all placeholder:text-slate-400"
                          />
                        </div>

                        {/* Submit Button */}
                        <div className="pt-2">
                          <button
                            type="submit"
                            disabled={loading}
                            style={{
                              width: '100%',
                              padding: '15px 24px',
                              borderRadius: '12px',
                              backgroundColor: '#0D9488',
                              color: '#FFFFFF',
                              fontWeight: 700,
                              fontSize: '15px',
                              border: 'none',
                              cursor: loading ? 'not-allowed' : 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              gap: '8px',
                              boxShadow: '0 4px 14px rgba(13, 148, 136, 0.35)',
                              transition: 'all 0.2s ease',
                              opacity: loading ? 0.8 : 1,
                            }}
                            onMouseEnter={(e) => {
                              if (!loading) e.currentTarget.style.backgroundColor = '#0F766E'
                            }}
                            onMouseLeave={(e) => {
                              if (!loading) e.currentTarget.style.backgroundColor = '#0D9488'
                            }}
                          >
                            {loading ? (
                              <>
                                <CircleNotch size={18} className="animate-spin" />
                                <span>{isVi ? 'Đang gửi thông tin...' : 'Submitting...'}</span>
                              </>
                            ) : (
                              <>
                                <span>{isVi ? 'Gửi thông tin giới thiệu' : 'Submit Now'}</span>
                                <PaperPlaneRight size={18} weight="bold" />
                              </>
                            )}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                </div>
              </div>
            </div>


          </div>
        </main>
      </div>

      {/* ========================================================================= */}
      {/* PRE-FOOTER CTA (STICKY REVEAL CURTAIN)                                    */}
      {/* ========================================================================= */}
      <div
        id="wrap-footer-reveal"
        style={{
          position: 'sticky',
          bottom: 0,
          zIndex: 1,
        }}
      >
        <PublicPreFooterCTA
          variant="centered-dark"
          bgImage={null}
          title={
            isVi
              ? 'Trải nghiệm giải pháp quản lý & xếp lịch studio thông minh'
              : 'Experience intelligent boutique scheduling & management'
          }
          subtitle={
            isVi
              ? 'Tự mình trải nghiệm sự khác biệt và tối ưu hóa vận hành studio ngay hôm nay.'
              : 'See the difference for yourself and optimize your studio operations today.'
          }
          ctaText={isVi ? 'Bắt đầu miễn phí' : 'Get Started Free'}
          ctaHref="/register"
          isHomepage={true}
        />
      </div>

      {/* ========================================================================= */}
      {/* ATTACHED PUBLIC FOOTER                                                   */}
      {/* ========================================================================= */}
      <div style={{ position: 'relative', zIndex: 2, backgroundColor: '#0F172A' }}>
        <PublicFooter />
      </div>
    </div>
  )
}
