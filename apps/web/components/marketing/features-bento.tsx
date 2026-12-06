'use client'

import React from 'react'
import {
  Sparkle,
  CaretRight,
  ShieldCheck,
  CheckCircle,
  ChatCircleText,
  CreditCard,
  Gift,
  WifiHigh,
  BatteryFull,
  CellSignalFull,
  WarningCircle,
  CalendarCheck,
  HourglassSimple,
} from '@phosphor-icons/react'
import { useTranslations, useLocale } from 'next-intl'

export function PublicFeaturesBento() {
  const t = useTranslations('marketing.bento')
  const locale = useLocale()

  return (
    <section id="features" style={{ padding: '96px 24px', backgroundColor: '#F8FAFC', color: '#111827', overflowX: 'hidden' }}>
      <div style={{ maxWidth: '1280px', margin: '0 auto' }}>
        {/* Section Header */}
        <div style={{ textAlign: 'center', marginBottom: '56px' }}>
          <h2
            style={{
              fontFamily: 'var(--font-manrope)',
              fontSize: 'clamp(32px, 4.2vw, 50px)',
              fontWeight: 800,
              color: '#111827',
              lineHeight: 1.18,
              letterSpacing: '-0.03em',
              maxWidth: '840px',
              margin: '0 auto 18px',
            }}
          >
            {t('title')}
          </h2>

          <p
            style={{
              fontFamily: 'var(--font-inter)',
              fontSize: '17px',
              color: '#475569',
              maxWidth: '720px',
              margin: '0 auto',
              lineHeight: 1.6,
              fontWeight: 450,
            }}
          >
            {t('subtitle')}
          </p>
        </div>

        {/* 6-Card Bento Grid */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '28px' }}>
          {/* ══════════════════════════════════════════════════════════
              ROW 1: Card 1 (60% width) + Card 2 (40% width)
              ══════════════════════════════════════════════════════════ */}
          <div className="bento-row bento-row-1">
            {/* Card 1: Xếp lịch thông minh, đặt chỗ và điểm danh 1-chạm (~60%) */}
            <div className="bento-card bento-card-flow" style={{ flex: '1.45' }}>
              <div style={{ marginBottom: '28px' }}>
                <h3 className="bento-card-title">{t('cards.card1.title')}</h3>
                <p className="bento-card-desc">{t('cards.card1.desc')}</p>
                <div className="bento-tags-row">
                  <span className="bento-tag">{locale === 'vi' ? 'Đặt lớp trên App' : 'Branded App Booking'}</span>
                  <span className="bento-tag">{locale === 'vi' ? 'Check-in QR 1-chạm' : '1-Tap QR Check-in'}</span>
                  <span className="bento-tag">{locale === 'vi' ? 'Danh sách chờ tự động' : 'Smart Waitlists'}</span>
                  <span className="bento-tag">{locale === 'vi' ? 'Tự động kiểm soát sĩ số' : 'Capacity Control'}</span>
                </div>
              </div>

              {/* Class Schedule UI Mockup */}
              <div
                style={{
                  backgroundColor: '#FFFFFF',
                  borderRadius: '18px',
                  padding: '20px 24px',
                  border: '1px solid #E2E8F0',
                  boxShadow: '0 4px 16px rgba(0, 0, 0, 0.04)',
                  overflowX: 'hidden',
                }}
              >
                {/* Timeline row 1: 08:30 */}
                <div className="bento-timeline-row-3" style={{ gap: '14px', alignItems: 'center', marginBottom: '14px' }}>
                  <div style={{ fontSize: '13px', fontWeight: 600, color: '#94A3B8', fontFamily: 'var(--font-inter)' }}>08:30</div>
                  <div
                    style={{
                      backgroundColor: '#F1F5F9',
                      borderRadius: '12px',
                      padding: '12px 14px',
                      border: '1px solid #E2E8F0',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '13.5px', color: '#111827', fontFamily: 'var(--font-manrope)' }}>Pilates Reformer Core</div>
                      <div style={{ fontSize: '11.5px', color: '#64748B' }}>08:30 - 09:30 • {locale === 'vi' ? 'HLV Hoàng Yến' : 'Coach Hoang Yen'}</div>
                    </div>
                    <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#0D9488', backgroundColor: '#CCFBF1', padding: '3px 8px', borderRadius: '6px' }}>
                      10/10 {locale === 'vi' ? 'kín chỗ' : 'booked'}
                    </span>
                  </div>
                  <div
                    style={{
                      backgroundColor: '#F8FAFC',
                      borderRadius: '12px',
                      padding: '12px 14px',
                      border: '1px solid #E2E8F0',
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: '13.5px', color: '#111827', fontFamily: 'var(--font-manrope)' }}>Yoga Vinyasa Flow</div>
                    <div style={{ fontSize: '11.5px', color: '#64748B' }}>08:30 - 09:30 • {locale === 'vi' ? 'HLV Minh Châu' : 'Coach Minh Chau'}</div>
                  </div>
                </div>

                {/* Timeline row 2: 17:30 with STUVIN Waitlist Notification */}
                <div style={{ display: 'grid', gridTemplateColumns: '70px 1fr', gap: '14px', alignItems: 'center', marginBottom: '14px' }}>
                  <div style={{ fontSize: '13px', fontWeight: 600, color: '#94A3B8', fontFamily: 'var(--font-inter)' }}>17:30</div>
                  <div
                    style={{
                      backgroundColor: '#EEF2FF',
                      borderRadius: '14px',
                      padding: '14px 16px',
                      border: '1px solid #C7D2FE',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                      <div>
                        <div style={{ fontWeight: 700, fontSize: '14px', color: '#1E1B4B', fontFamily: 'var(--font-manrope)' }}>Barre Classic & Movement</div>
                        <div style={{ fontSize: '12px', color: '#4F46E5' }}>17:30 - 18:30 • {locale === 'vi' ? 'Phòng tập A' : 'Studio Room A'}</div>
                      </div>
                      <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#0D9488', backgroundColor: '#CCFBF1', padding: '3px 8px', borderRadius: '6px' }}>
                        12/12 {locale === 'vi' ? 'kín chỗ' : 'booked'}
                      </span>
                    </div>
                    {/* Waitlist Auto-Sync Notice */}
                    <div
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        backgroundColor: '#2DD4BF',
                        color: '#090D16',
                        fontSize: '11.5px',
                        fontWeight: 700,
                        padding: '4px 10px',
                        borderRadius: '6px',
                      }}
                    >
                      <Sparkle size={13} weight="fill" />
                      <span>{locale === 'vi' ? 'Tự động đẩy 2 học viên từ hàng đợi vào lớp khi có ca hủy' : 'Auto-filled 2 waitlisted members when spots opened'}</span>
                    </div>
                  </div>
                </div>

                {/* Timeline row 3: 18:45 */}
                <div style={{ display: 'grid', gridTemplateColumns: '70px 1fr', gap: '14px', alignItems: 'center' }}>
                  <div style={{ fontSize: '13px', fontWeight: 600, color: '#94A3B8', fontFamily: 'var(--font-inter)' }}>18:45</div>
                  <div
                    style={{
                      backgroundColor: '#F1F5F9',
                      borderRadius: '12px',
                      padding: '12px 14px',
                      border: '1px solid #E2E8F0',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '13.5px', color: '#111827', fontFamily: 'var(--font-manrope)' }}>
                        {locale === 'vi' ? 'HIIT Thể Lực Nhóm Nhỏ' : 'Small Group HIIT & Strength'}
                      </div>
                      <div style={{ fontSize: '11.5px', color: '#64748B' }}>18:45 - 19:45 • {locale === 'vi' ? 'HLV Tuấn Kiệt' : 'Coach Tuan Kiet'}</div>
                    </div>
                    <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#0D9488', backgroundColor: '#CCFBF1', padding: '3px 8px', borderRadius: '6px' }}>
                      6/6 {locale === 'vi' ? 'kín chỗ' : 'booked'}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Card 2: Vận hành quầy lễ tân tinh gọn & Bán lẻ POS (~40%) */}
            <div className="bento-card bento-card-scenes" style={{ flex: '1' }}>
              <div style={{ marginBottom: '24px' }}>
                <h3 className="bento-card-title">{t('cards.card2.title')}</h3>
                <p className="bento-card-desc">{t('cards.card2.desc')}</p>
                <div className="bento-tags-row">
                  <span className="bento-tag">{locale === 'vi' ? 'Bán lẻ tại quầy POS' : 'Studio Retail POS'}</span>
                  <span className="bento-tag">{locale === 'vi' ? 'Kiểm soát ca trực' : 'Shift Management'}</span>
                  <span className="bento-tag">{locale === 'vi' ? 'Hóa đơn VietQR động' : 'Dynamic VietQR'}</span>
                </div>
              </div>

              {/* Studio Front Desk Photo */}
              <div style={{ position: 'relative', width: '100%', borderRadius: '18px', overflow: 'hidden', height: '240px' }}>
                <img
                  src="https://images.unsplash.com/photo-1540497077202-7c8a3999166f?auto=format&fit=crop&w=800&q=80"
                  alt="Modern Studio Front Desk"
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
                <div
                  style={{
                    position: 'absolute',
                    bottom: '16px',
                    left: '16px',
                    right: '16px',
                    backgroundColor: 'rgba(15, 23, 42, 0.9)',
                    backdropFilter: 'blur(8px)',
                    borderRadius: '12px',
                    padding: '10px 14px',
                    color: '#FFFFFF',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '4px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', fontWeight: 700 }}>
                    <span style={{ width: '8px', height: '8px', borderRadius: '50%', backgroundColor: '#2DD4BF' }} />
                    <span>{locale === 'vi' ? 'Kết ca sáng: 14 lượt check-in • Doanh thu POS: 6.450.000đ' : 'Morning Shift: 14 check-ins • POS Revenue: 6,450,000 VND'}</span>
                  </div>
                  <div style={{ fontSize: '11px', color: '#94A3B8', paddingLeft: '16px', display: 'flex', alignItems: 'center', gap: '5px' }}>
                    <CheckCircle size={14} weight="fill" color="#2DD4BF" style={{ flexShrink: 0 }} />
                    <span>{locale === 'vi' ? 'Đối soát VietQR khớp 100% tài khoản ngân hàng' : '100% instant VietQR matched with bank statement'}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* ══════════════════════════════════════════════════════════
              ROW 2: Card 3 (Full Width 100%): Thấu hiểu học viên, phát hiện sớm nguy cơ dừng tập
              ══════════════════════════════════════════════════════════ */}
          <div className="bento-card bento-card-full bento-card-ai">
            <div className="bento-ai-split">
              {/* Left Side: Text, Tags & Member Status Badges */}
              <div className="bento-ai-left" style={{ flex: '1.1', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                <div>
                  <h3 className="bento-card-title">{t('cards.card3.title')}</h3>
                  <p className="bento-card-desc" style={{ maxWidth: '580px' }}>{t('cards.card3.desc')}</p>
                  <div className="bento-tags-row" style={{ marginBottom: '32px' }}>
                    <span className="bento-tag">{locale === 'vi' ? 'Hồ sơ học viên 360°' : '360° Member Profiles'}</span>
                    <span className="bento-tag">{locale === 'vi' ? 'Cảnh báo nguy cơ dừng tập' : 'Churn Risk Alerts'}</span>
                    <span className="bento-tag">{locale === 'vi' ? 'Tỷ lệ gia hạn thẻ tập' : 'Renewal Forecasting'}</span>
                    <span className="bento-tag" style={{ color: '#0D9488', backgroundColor: '#CCFBF1', borderColor: '#99F6E4', display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                      <Sparkle size={13} weight="fill" color="#0D9488" />
                      <span>{locale === 'vi' ? 'Trợ lý thông minh STUVIN' : 'STUVIN Studio OS'}</span>
                    </span>
                  </div>
                </div>

                {/* 3 Floating Member Insight Badges */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', marginTop: '12px' }}>
                  {/* Member 1: Minh Thư */}
                  <div className="member-insight-badge" style={{ alignSelf: 'flex-start', marginLeft: '32px' }}>
                    <img
                      src="https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=120&q=80"
                      alt="Minh Thu"
                      className="member-insight-avatar"
                    />
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ fontWeight: 700, fontSize: '13.5px', color: '#111827' }}>{t('cards.card3.member1Name')}</span>
                        <span style={{ fontSize: '11px', fontWeight: 700, color: '#D97706', backgroundColor: '#FEF3C7', padding: '1px 6px', borderRadius: '4px' }}>
                          {t('cards.card3.member1Tag')}
                        </span>
                      </div>
                      <div style={{ fontSize: '12px', color: '#64748B' }}>{t('cards.card3.member1Desc')}</div>
                    </div>
                  </div>

                  {/* Member 2: Hoàng Nam */}
                  <div className="member-insight-badge" style={{ alignSelf: 'flex-start', marginLeft: '90px' }}>
                    <img
                      src="https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=120&q=80"
                      alt="Hoang Nam"
                      className="member-insight-avatar"
                    />
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ fontWeight: 700, fontSize: '13.5px', color: '#111827' }}>{t('cards.card3.member2Name')}</span>
                        <span style={{ fontSize: '11px', fontWeight: 700, color: '#0D9488', backgroundColor: '#CCFBF1', padding: '1px 6px', borderRadius: '4px' }}>
                          {t('cards.card3.member2Tag')}
                        </span>
                      </div>
                      <div style={{ fontSize: '12px', color: '#64748B' }}>{t('cards.card3.member2Desc')}</div>
                    </div>
                  </div>

                  {/* Member 3: Phương Linh */}
                  <div className="member-insight-badge" style={{ alignSelf: 'flex-start', marginLeft: '12px' }}>
                    <img
                      src="https://images.unsplash.com/photo-1544005313-94ddf0286df2?auto=format&fit=crop&w=120&q=80"
                      alt="Phuong Linh"
                      className="member-insight-avatar"
                    />
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <span style={{ fontWeight: 700, fontSize: '13.5px', color: '#111827' }}>{t('cards.card3.member3Name')}</span>
                        <span style={{ fontSize: '11px', fontWeight: 700, color: '#DC2626', backgroundColor: '#FEE2E2', padding: '1px 6px', borderRadius: '4px' }}>
                          {t('cards.card3.member3Tag')}
                        </span>
                      </div>
                      <div style={{ fontSize: '12px', color: '#64748B' }}>{t('cards.card3.member3Desc')}</div>
                    </div>
                  </div>
                </div>
              </div>

              {/* Right Side: Large Realistic iPhone Pro Mockup */}
              <div className="phone-mockup-wrapper">
                <div className="phone-mockup">
                  {/* Phone Physical Buttons */}
                  <div className="phone-btn phone-btn-action" />
                  <div className="phone-btn phone-btn-volup" />
                  <div className="phone-btn phone-btn-voldown" />
                  <div className="phone-btn phone-btn-power" />

                  {/* Dynamic Island */}
                  <div className="phone-island">
                    <div className="phone-island-camera" />
                  </div>

                  {/* Status Bar */}
                  <div className="phone-statusbar">
                    <span className="phone-time">9:41</span>
                    <div className="phone-status-icons">
                      <CellSignalFull size={14} weight="fill" color="#0F172A" />
                      <WifiHigh size={15} weight="bold" color="#0F172A" />
                      <BatteryFull size={20} weight="fill" color="#0F172A" />
                    </div>
                  </div>

                  {/* Inside Screen Container */}
                  <div className="phone-screen-body">
                    {/* Member Profile Compact Header */}
                    <div className="phone-member-header">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                        <img
                          src="https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=120&q=80"
                          alt="Member"
                          className="phone-member-avatar"
                        />
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                            <span className="phone-member-name">{t('cards.card3.phoneMemberName')}</span>
                            <span className="phone-member-status">{t('cards.card3.phoneMemberStatus')}</span>
                          </div>
                          <div className="phone-member-id">{t('cards.card3.phoneMemberId')}</div>
                        </div>
                      </div>
                      <span className="phone-crm-badge">CRM 360°</span>
                    </div>

                    {/* 1. Remaining Credits & Pass Expiration */}
                    <div className="phone-credits-card">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px' }}>
                        <span className="phone-pass-name">{t('cards.card3.phonePassName')}</span>
                        <span className="phone-expiring-badge">
                          <HourglassSimple size={10} weight="fill" />
                          <span>{t('cards.card3.phonePassExpiry')}</span>
                        </span>
                      </div>
                      
                      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: '5px' }}>
                        <span className="phone-credits-val">{t('cards.card3.phoneCreditsRemaining')}</span>
                        <span className="phone-credits-used-text">{t('cards.card3.phoneCreditsUsed')}</span>
                      </div>

                      {/* Visual Progress Bar */}
                      <div className="phone-progress-track">
                        <div className="phone-progress-fill" style={{ width: '93%' }} />
                      </div>
                    </div>

                    {/* 2. STUVIN Churn Risk Retention Alert */}
                    <div className="phone-retention-box">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '5px', marginBottom: '3px' }}>
                        <WarningCircle size={13} weight="fill" color="#D97706" />
                        <span className="phone-retention-title">{t('cards.card3.phoneAlertTitle')}</span>
                      </div>
                      <p className="phone-retention-desc">{t('cards.card3.phoneAlertDesc')}</p>
                      <div className="phone-retention-btn">
                        <ChatCircleText size={12} weight="fill" />
                        <span>{t('cards.card3.phoneAlertAction')}</span>
                      </div>
                    </div>

                    {/* 3. Engagement & Attendance Histories */}
                    <div className="phone-history-card">
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '7px', paddingBottom: '5px', borderBottom: '1px solid #F1F5F9' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '5px' }}>
                          <CalendarCheck size={12} weight="bold" color="#0D9488" />
                          <span className="phone-history-header">{t('cards.card3.phoneHistoryTitle')}</span>
                        </div>
                        <span style={{ fontSize: '9px', color: '#0D9488', fontWeight: 700, fontFamily: 'var(--font-inter)', backgroundColor: '#CCFBF1', padding: '1.5px 5px', borderRadius: '4px' }}>
                          28 {t('cards.card3.phoneAttendedLabel')} • 94%
                        </span>
                      </div>

                      <div className="phone-history-list">
                        <div className="phone-history-item">
                          <div className="phone-check-icon">
                            <CheckCircle size={12} weight="fill" color="#0D9488" />
                          </div>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div className="phone-history-class">{t('cards.card3.phoneHistory1Title')}</div>
                            <div className="phone-history-meta">{t('cards.card3.phoneHistory1Time')}</div>
                          </div>
                          <span className="phone-history-tag">{t('cards.card3.phoneCheckinStatus')}</span>
                        </div>

                        <div className="phone-history-item">
                          <div className="phone-check-icon">
                            <CheckCircle size={12} weight="fill" color="#0D9488" />
                          </div>
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div className="phone-history-class">{t('cards.card3.phoneHistory2Title')}</div>
                            <div className="phone-history-meta">{t('cards.card3.phoneHistory2Time')}</div>
                          </div>
                          <span className="phone-history-tag">{t('cards.card3.phoneCheckinStatus')}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* ══════════════════════════════════════════════════════════
              ROW 3: Card 4 (45% width) + Card 5 (55% width)
              ══════════════════════════════════════════════════════════ */}
          <div className="bento-row bento-row-3">
            {/* Card 4: Quản lý giáo viên và tự động tính lương theo buổi (~45%) */}
            <div className="bento-card bento-card-team" style={{ flex: '1.05' }}>
              <div style={{ marginBottom: '24px' }}>
                <h3 className="bento-card-title">{t('cards.card4.title')}</h3>
                <p className="bento-card-desc">{t('cards.card4.desc')}</p>
                <div className="bento-tags-row">
                  <span className="bento-tag">{locale === 'vi' ? 'Tính lương ca dạy tự động' : 'Automated Class Wages'}</span>
                  <span className="bento-tag">{locale === 'vi' ? 'Thưởng sĩ số lớp đông' : 'Head-count Bonuses'}</span>
                  <span className="bento-tag">{locale === 'vi' ? 'Hoa hồng PT 1:1' : 'PT Commissions'}</span>
                  <span className="bento-tag">{locale === 'vi' ? 'Phiếu lương trên App' : 'App Pay Slips'}</span>
                </div>
              </div>

              {/* Coach Image with Floating Payroll Stats */}
              <div style={{ position: 'relative', width: '100%', borderRadius: '18px', overflow: 'hidden', height: '260px' }}>
                <img
                  src="https://images.unsplash.com/photo-1594737625785-a6cbdabd333c?auto=format&fit=crop&w=800&q=80"
                  alt="Coach checking schedule"
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />

                {/* Floating mini stats card */}
                <div
                  style={{
                    position: 'absolute',
                    top: '18px',
                    left: '18px',
                    backgroundColor: 'rgba(255, 255, 255, 0.95)',
                    backdropFilter: 'blur(10px)',
                    borderRadius: '14px',
                    padding: '14px 16px',
                    border: '1px solid rgba(255, 255, 255, 0.7)',
                    boxShadow: '0 8px 24px rgba(0, 0, 0, 0.12)',
                    minWidth: '180px',
                  }}
                >
                  <div style={{ marginBottom: '8px' }}>
                    <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 600 }}>{t('cards.card4.sessionsMonth')}</div>
                    <div style={{ fontSize: '16px', fontWeight: 800, color: '#111827', fontFamily: 'var(--font-manrope)' }}>
                      {locale === 'vi' ? '48 ca dạy hoàn thành' : '48 classes completed'}
                    </div>
                  </div>
                  <div style={{ marginBottom: '8px' }}>
                    <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 600 }}>{t('cards.card4.classPay')}</div>
                    <div style={{ fontSize: '14px', fontWeight: 700, color: '#475569' }}>
                      {locale === 'vi' ? '28.400.000đ' : '28,400,000 VND'}
                    </div>
                  </div>
                  <div style={{ marginBottom: '8px' }}>
                    <div style={{ fontSize: '11px', color: '#64748B', fontWeight: 600 }}>{t('cards.card4.commissionPay')}</div>
                    <div style={{ fontSize: '14px', fontWeight: 700, color: '#475569' }}>
                      {locale === 'vi' ? '10.200.000đ' : '10,200,000 VND'}
                    </div>
                  </div>
                  <div style={{ paddingTop: '8px', borderTop: '1px solid #E2E8F0' }}>
                    <div style={{ fontSize: '11px', color: '#0D9488', fontWeight: 700 }}>{t('cards.card4.totalPay')}</div>
                    <div style={{ fontSize: '17px', fontWeight: 800, color: '#0D9488', fontFamily: 'var(--font-manrope)' }}>
                      {locale === 'vi' ? '38.600.000đ' : '38,600,000 VND'}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Card 5: Tự động hóa chăm sóc học viên qua Zalo & SMS (~55%) */}
            <div className="bento-card bento-card-marketing" style={{ flex: '1.25' }}>
              <div style={{ marginBottom: '24px' }}>
                <h3 className="bento-card-title">{t('cards.card5.title')}</h3>
                <p className="bento-card-desc">{t('cards.card5.desc')}</p>
                <div className="bento-tags-row">
                  <span className="bento-tag">{locale === 'vi' ? 'Tích hợp Zalo ZNS chính thức' : 'Official Zalo ZNS'}</span>
                  <span className="bento-tag">{locale === 'vi' ? 'SMS Brandname' : 'SMS Brandname'}</span>
                  <span className="bento-tag">{locale === 'vi' ? 'Kịch bản chăm sóc tự động' : 'Trigger Workflows'}</span>
                  <span className="bento-tag">{locale === 'vi' ? 'Tăng 35% tỷ lệ gia hạn' : '+35% Renewal Rate'}</span>
                </div>
              </div>

              {/* Audience Segment Widget + Message Bubbles */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {/* Segment Filter Header Card */}
                <div
                  style={{
                    backgroundColor: '#FFFFFF',
                    borderRadius: '16px',
                    padding: '14px 18px',
                    border: '1px solid #E2E8F0',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: '10px',
                    boxShadow: '0 2px 10px rgba(0, 0, 0, 0.03)',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <div style={{ display: 'flex', marginLeft: '4px' }}>
                      <img src="https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=80&q=80" alt="u1" style={{ width: '28px', height: '28px', borderRadius: '50%', border: '2px solid white' }} />
                      <img src="https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=80&q=80" alt="u2" style={{ width: '28px', height: '28px', borderRadius: '50%', border: '2px solid white', marginLeft: '-8px' }} />
                    </div>
                    <div>
                      <div style={{ fontSize: '13px', fontWeight: 700, color: '#111827' }}>{t('cards.card5.segmentTitle')}</div>
                      <div style={{ fontSize: '11px', color: '#64748B' }}>{t('cards.card5.segmentDesc')}</div>
                    </div>
                  </div>
                  <div style={{ fontSize: '12px', color: '#0D9488', fontWeight: 700, backgroundColor: '#CCFBF1', padding: '3px 10px', borderRadius: '6px' }}>
                    {t('cards.card5.segmentCount')}
                  </div>
                </div>

                {/* Notification Bubble 1: Zalo ZNS */}
                <div
                  style={{
                    backgroundColor: '#FFFFFF',
                    borderRadius: '14px',
                    padding: '12px 16px',
                    border: '1px solid #E2E8F0',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                    boxShadow: '0 2px 8px rgba(0, 0, 0, 0.02)',
                  }}
                >
                  <div
                    style={{
                      width: '32px',
                      height: '32px',
                      borderRadius: '10px',
                      backgroundColor: '#E0F2FE',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <ChatCircleText size={18} weight="fill" color="#0284C7" />
                  </div>
                  <div style={{ fontSize: '12.5px', color: '#1E293B', lineHeight: 1.45 }}>
                    <strong style={{ color: '#0284C7' }}>[Zalo ZNS]</strong> {locale === 'vi' ? 'Chào Thảo, lớp Reformer của bạn bắt đầu lúc 18:00 hôm nay. Quét mã QR tại quầy để check-in nhé!' : 'Hi Thao, your Reformer class starts at 18:00 today. Scan QR at front desk to check-in!'}
                  </div>
                </div>

                {/* Notification Bubble 2: VietQR Renewal Link */}
                <div
                  style={{
                    backgroundColor: '#FFFFFF',
                    borderRadius: '14px',
                    padding: '12px 16px',
                    border: '1px solid #E2E8F0',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                    boxShadow: '0 2px 8px rgba(0, 0, 0, 0.02)',
                  }}
                >
                  <div
                    style={{
                      width: '32px',
                      height: '32px',
                      borderRadius: '10px',
                      backgroundColor: '#CCFBF1',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <CreditCard size={18} weight="fill" color="#0D9488" />
                  </div>
                  <div style={{ fontSize: '12.5px', color: '#1E293B', lineHeight: 1.45 }}>
                    <strong style={{ color: '#0D9488' }}>[VietQR]</strong> {locale === 'vi' ? 'Gói 30 buổi của bạn còn 2 buổi. Bấm vào đây để gia hạn qua VietQR và nhận ưu đãi 10%.' : 'Your 30-class pass has 2 credits left. Tap here to renew via VietQR with 10% off.'}
                  </div>
                </div>

                {/* Notification Bubble 3: Birthday / Workshop */}
                <div
                  style={{
                    backgroundColor: '#FFFFFF',
                    borderRadius: '14px',
                    padding: '12px 16px',
                    border: '1px solid #E2E8F0',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '12px',
                    boxShadow: '0 2px 8px rgba(0, 0, 0, 0.02)',
                  }}
                >
                  <div
                    style={{
                      width: '32px',
                      height: '32px',
                      borderRadius: '10px',
                      backgroundColor: '#F3E8FF',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <Gift size={18} weight="fill" color="#7C3AED" />
                  </div>
                  <div style={{ fontSize: '12.5px', color: '#1E293B', lineHeight: 1.45 }}>
                    <strong style={{ color: '#7C3AED' }}>{locale === 'vi' ? '[Tri ân]' : '[Celebration]'}</strong> {locale === 'vi' ? 'Chúc mừng sinh nhật Phương Linh! Studio gửi tặng bạn 1 buổi tập workshop trải nghiệm cuối tuần.' : 'Happy Birthday Linh! Studio gifted you a complimentary weekend workshop session.'}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* ══════════════════════════════════════════════════════════
              ROW 4: Card 6 (Full Width 100%): Chuyển giao dữ liệu 1-1 và hỗ trợ chuyên nghiệp tận tâm
              ══════════════════════════════════════════════════════════ */}
          <div className="bento-card bento-card-full bento-card-support">
            <div className="bento-support-split">
              {/* Left Side */}
              <div style={{ flex: '1.2' }}>
                <h3 className="bento-card-title">{t('cards.card6.title')}</h3>
                <p className="bento-card-desc" style={{ maxWidth: '580px' }}>{t('cards.card6.desc')}</p>
                <div className="bento-tags-row">
                  <span className="bento-tag">{locale === 'vi' ? 'Chuyển dữ liệu từ Excel miễn phí' : 'Free Excel & Data Migration'}</span>
                  <span className="bento-tag">{locale === 'vi' ? 'Khởi tạo studio trong 5 phút' : '5-Minute Studio Setup'}</span>
                  <span className="bento-tag">{locale === 'vi' ? 'Nhóm Zalo hỗ trợ riêng 24/7' : 'Dedicated Zalo Group 24/7'}</span>
                  <span className="bento-tag">{locale === 'vi' ? 'Đào tạo đội ngũ tận nơi' : 'On-site Studio Training'}</span>
                </div>
              </div>

              {/* Right Side: STUVIN Support Team Card */}
              <div style={{ flex: '1', position: 'relative', minHeight: '220px' }}>
                <div
                  style={{
                    backgroundColor: '#FFFFFF',
                    borderRadius: '20px',
                    padding: '24px',
                    border: '1px solid #E2E8F0',
                    boxShadow: '0 6px 20px rgba(0, 0, 0, 0.04)',
                    maxWidth: '400px',
                  }}
                >
                  <div style={{ fontSize: '14px', fontWeight: 700, color: '#111827', marginBottom: '18px', fontFamily: 'var(--font-manrope)' }}>
                    {t('cards.card6.teamTitle')}
                  </div>

                  {/* Specialist 1: Minh Trí */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingBottom: '12px', borderBottom: '1px solid #F1F5F9', marginBottom: '12px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <div style={{ position: 'relative' }}>
                        <img src="https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?auto=format&fit=crop&w=100&q=80" alt="Minh Tri" style={{ width: '36px', height: '36px', borderRadius: '50%', objectFit: 'cover' }} />
                        <span style={{ position: 'absolute', bottom: '0', right: '0', width: '9px', height: '9px', borderRadius: '50%', backgroundColor: '#22C55E', border: '2px solid white' }} />
                      </div>
                      <div>
                        <div style={{ fontSize: '13px', fontWeight: 700, color: '#111827' }}>{t('cards.card6.spec1Name')}</div>
                        <div style={{ fontSize: '11.5px', color: '#64748B' }}>{t('cards.card6.spec1Role')}</div>
                      </div>
                    </div>
                    <CaretRight size={14} color="#94A3B8" />
                  </div>

                  {/* Specialist 2: Thu Hà */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingBottom: '12px', borderBottom: '1px solid #F1F5F9', marginBottom: '12px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <div style={{ position: 'relative' }}>
                        <img src="https://images.unsplash.com/photo-1580489944761-15a19d654956?auto=format&fit=crop&w=100&q=80" alt="Thu Ha" style={{ width: '36px', height: '36px', borderRadius: '50%', objectFit: 'cover' }} />
                        <span style={{ position: 'absolute', bottom: '0', right: '0', width: '9px', height: '9px', borderRadius: '50%', backgroundColor: '#22C55E', border: '2px solid white' }} />
                      </div>
                      <div>
                        <div style={{ fontSize: '13px', fontWeight: 700, color: '#111827' }}>{t('cards.card6.spec2Name')}</div>
                        <div style={{ fontSize: '11.5px', color: '#64748B' }}>{t('cards.card6.spec2Role')}</div>
                      </div>
                    </div>
                    <CaretRight size={14} color="#94A3B8" />
                  </div>

                  {/* Specialist 3: Hoàng Anh */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <div style={{ position: 'relative' }}>
                        <img src="https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=100&q=80" alt="Hoang Anh" style={{ width: '36px', height: '36px', borderRadius: '50%', objectFit: 'cover' }} />
                        <span style={{ position: 'absolute', bottom: '0', right: '0', width: '9px', height: '9px', borderRadius: '50%', backgroundColor: '#22C55E', border: '2px solid white' }} />
                      </div>
                      <div>
                        <div style={{ fontSize: '13px', fontWeight: 700, color: '#111827' }}>{t('cards.card6.spec3Name')}</div>
                        <div style={{ fontSize: '11.5px', color: '#64748B' }}>{t('cards.card6.spec3Role')}</div>
                      </div>
                    </div>
                    <CaretRight size={14} color="#94A3B8" />
                  </div>
                </div>

                {/* Guarantee Pill Badge */}
                <div
                  style={{
                    position: 'absolute',
                    bottom: '-10px',
                    right: '8px',
                    backgroundColor: '#0F172A',
                    color: '#FFFFFF',
                    borderRadius: '12px',
                    padding: '10px 14px',
                    boxShadow: '0 8px 24px rgba(0, 0, 0, 0.2)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '8px',
                    fontSize: '12px',
                    fontWeight: 600,
                  }}
                >
                  <ShieldCheck size={18} color="#2DD4BF" weight="fill" />
                  <span>{t('cards.card6.guarantee')}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <style jsx>{`
        .bento-row {
          display: flex;
          gap: 28px;
        }

        .bento-card {
          background-color: #FFFFFF;
          border-radius: 28px;
          padding: 38px;
          border: 1px solid #E2E8F0;
          box-shadow: 0 4px 20px -2px rgba(0, 0, 0, 0.04);
          display: flex;
          flex-direction: column;
          justify-content: space-between;
          transition: transform 200ms ease, box-shadow 200ms ease;
        }

        .bento-card:hover {
          transform: translateY(-3px);
          box-shadow: 0 10px 30px -4px rgba(0, 0, 0, 0.08);
        }

        .bento-card-full {
          width: 100%;
        }

        .bento-card-title {
          font-family: var(--font-manrope);
          font-size: clamp(22px, 2.2vw, 28px);
          font-weight: 800;
          color: #111827;
          letter-spacing: -0.02em;
          line-height: 1.25;
          margin: 0 0 12px 0;
        }

        .bento-card-desc {
          font-family: var(--font-inter);
          font-size: 15px;
          color: #475569;
          line-height: 1.55;
          margin: 0 0 20px 0;
          font-weight: 450;
        }

        .bento-tags-row {
          display: flex;
          flex-wrap: wrap;
          gap: 8px;
        }

        .bento-tag {
          display: inline-flex;
          align-items: center;
          padding: 6px 14px;
          border-radius: 9999px;
          background-color: #F1F5F9;
          color: #334155;
          font-size: 12.5px;
          font-weight: 600;
          font-family: var(--font-inter);
          border: 1px solid #E2E8F0;
        }

        .bento-card-ai {
          background-color: #F4F8F5;
          border: 1px solid #D8EADF;
          overflow: hidden;
          padding: 38px 0 0 38px !important;
        }

        .bento-ai-split {
          display: flex;
          align-items: stretch;
          gap: 40px;
          width: 100%;
        }

        .bento-support-split {
          display: flex;
          align-items: center;
          gap: 40px;
        }

        .bento-ai-left {
          padding-bottom: 38px;
        }

        .member-insight-badge {
          display: inline-flex;
          align-items: center;
          gap: 10px;
          background-color: #FFFFFF;
          border-radius: 9999px;
          padding: 6px 16px 6px 8px;
          border: 1px solid #E2E8F0;
          box-shadow: 0 4px 14px rgba(0, 0, 0, 0.05);
        }

        .member-insight-avatar {
          width: 32px;
          height: 32px;
          border-radius: 50%;
          object-fit: cover;
        }

        .phone-mockup-wrapper {
          flex: 0.95;
          display: flex;
          justify-content: flex-end;
          align-items: flex-end;
          position: relative;
          overflow: hidden;
          padding-right: 80px;
        }

        .phone-mockup {
          width: 320px;
          height: 480px;
          max-width: 100%;
          background-color: #FFFFFF;
          border-radius: 44px 44px 0 0;
          border: 8px solid #1A1E24;
          border-bottom-width: 0;
          box-shadow: 0 0 0 1px #334155, 0 -6px 20px -2px rgba(0, 0, 0, 0.1), 0 20px 40px rgba(0, 0, 0, 0.16);
          position: relative;
          display: flex;
          flex-direction: column;
          box-sizing: border-box;
          overflow: hidden;
        }

        .phone-btn {
          position: absolute;
          background-color: #374151;
          z-index: 1;
        }

        .phone-btn-action {
          top: 76px;
          left: -12px;
          width: 3px;
          height: 18px;
          border-radius: 2px 0 0 2px;
        }

        .phone-btn-volup {
          top: 108px;
          left: -12px;
          width: 3px;
          height: 36px;
          border-radius: 2px 0 0 2px;
        }

        .phone-btn-voldown {
          top: 154px;
          left: -12px;
          width: 3px;
          height: 36px;
          border-radius: 2px 0 0 2px;
        }

        .phone-btn-power {
          top: 114px;
          right: -12px;
          width: 3px;
          height: 48px;
          border-radius: 0 2px 2px 0;
        }

        .phone-island {
          position: absolute;
          top: 10px;
          left: 50%;
          transform: translateX(-50%);
          width: 82px;
          height: 24px;
          background-color: #000000;
          border-radius: 9999px;
          z-index: 10;
          display: flex;
          align-items: center;
          justify-content: flex-end;
          padding-right: 9px;
        }

        .phone-island-camera {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: radial-gradient(circle at 35% 35%, #1e293b, #000000);
          border: 1px solid #1e293b;
        }

        .phone-statusbar {
          display: flex;
          justify-content: space-between;
          align-items: center;
          padding: 12px 22px 8px;
          position: relative;
          z-index: 5;
        }

        .phone-time {
          font-family: var(--font-inter);
          font-size: 13px;
          font-weight: 650;
          color: #0F172A;
          letter-spacing: -0.01em;
        }

        .phone-status-icons {
          display: flex;
          align-items: center;
          gap: 6px;
        }

        .phone-screen-body {
          padding: 6px 14px 14px;
          display: flex;
          flex-direction: column;
          gap: 8px;
        }

        .phone-member-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          padding-bottom: 7px;
          border-bottom: 1px solid #F1F5F9;
        }

        .phone-crm-badge {
          background-color: #F0FDF4;
          color: #166534;
          font-size: 8.5px;
          font-weight: 800;
          padding: 2px 6px;
          border-radius: 4px;
          border: 1px solid #BBF7D0;
          letter-spacing: 0.04em;
        }

        .phone-member-avatar {
          width: 32px;
          height: 32px;
          border-radius: 50%;
          object-fit: cover;
          border: 1.5px solid #0D9488;
        }

        .phone-member-name {
          font-size: 12.5px;
          font-weight: 700;
          color: #0F172A;
          font-family: var(--font-manrope);
        }

        .phone-member-status {
          font-size: 9px;
          font-weight: 700;
          color: #0D9488;
          background-color: #CCFBF1;
          padding: 1px 5px;
          border-radius: 4px;
        }

        .phone-member-id {
          font-size: 9.5px;
          color: #64748B;
          font-family: var(--font-inter);
          margin-top: 0.5px;
        }

        .phone-credits-card {
          background-color: #FFFFFF;
          border: 1px solid #E2E8F0;
          border-radius: 11px;
          padding: 8px 11px;
          box-shadow: 0 2px 6px rgba(0, 0, 0, 0.03);
        }

        .phone-pass-name {
          font-size: 11px;
          font-weight: 700;
          color: #1E293B;
          font-family: var(--font-inter);
        }

        .phone-expiring-badge {
          display: inline-flex;
          align-items: center;
          gap: 3px;
          font-size: 9px;
          font-weight: 700;
          color: #B45309;
          background-color: #FEF3C7;
          padding: 1.5px 5px;
          border-radius: 4px;
        }

        .phone-credits-val {
          font-size: 13.5px;
          font-weight: 800;
          color: #0F172A;
          font-family: var(--font-manrope);
        }

        .phone-credits-used-text {
          font-size: 9px;
          color: #64748B;
          font-family: var(--font-inter);
        }

        .phone-progress-track {
          width: 100%;
          height: 5px;
          background-color: #F1F5F9;
          border-radius: 9999px;
          overflow: hidden;
          margin-top: 3px;
        }

        .phone-progress-fill {
          height: 100%;
          background: linear-gradient(90deg, #0D9488 0%, #14B8A6 75%, #F59E0B 100%);
          border-radius: 9999px;
        }

        .phone-retention-box {
          background-color: #FEF3C7;
          border: 1px solid #FCD34D;
          border-radius: 11px;
          padding: 7px 10px;
        }

        .phone-retention-title {
          font-size: 10.5px;
          font-weight: 700;
          color: #92400E;
          font-family: var(--font-inter);
        }

        .phone-retention-desc {
          font-size: 9.5px;
          color: #78350F;
          line-height: 1.35;
          margin: 0 0 5px 0;
          font-family: var(--font-inter);
        }

        .phone-retention-btn {
          background-color: #0D9488;
          color: #FFFFFF;
          font-size: 10px;
          font-weight: 700;
          padding: 4.5px 8px;
          border-radius: 6px;
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 5px;
          cursor: default;
          width: 100%;
          box-sizing: border-box;
        }

        .phone-history-card {
          background-color: #FFFFFF;
          border: 1px solid #E2E8F0;
          border-radius: 11px;
          padding: 7px 10px;
          box-shadow: 0 2px 6px rgba(0, 0, 0, 0.02);
        }

        .phone-history-header {
          font-size: 10px;
          font-weight: 700;
          color: #334155;
          font-family: var(--font-inter);
          text-transform: uppercase;
          letter-spacing: 0.03em;
        }

        .phone-history-list {
          display: flex;
          flex-direction: column;
          gap: 5px;
        }

        .phone-history-item {
          display: flex;
          align-items: center;
          gap: 6px;
          padding-bottom: 4px;
          border-bottom: 1px solid #F1F5F9;
        }

        .phone-history-item:last-child {
          padding-bottom: 0;
          border-bottom: none;
        }

        .phone-check-icon {
          width: 15px;
          height: 15px;
          border-radius: 50%;
          background-color: #CCFBF1;
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
        }

        .phone-history-class {
          font-size: 10px;
          font-weight: 700;
          color: #1E293B;
          font-family: var(--font-inter);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .phone-history-meta {
          font-size: 8.5px;
          color: #64748B;
          font-family: var(--font-inter);
        }

        .phone-history-tag {
          font-size: 8px;
          font-weight: 700;
          color: #059669;
          background-color: #ECFDF5;
          padding: 1px 4px;
          border-radius: 4px;
          flex-shrink: 0;
        }

        @media (max-width: 1024px) {
          .bento-row {
            flex-direction: column;
          }
          .bento-ai-split,
          .bento-support-split {
            flex-direction: column;
            align-items: stretch;
          }
          .bento-card-ai {
            padding: 32px 24px 0 24px !important;
          }
          .bento-ai-left {
            padding-bottom: 24px;
          }
          .phone-mockup-wrapper {
            margin-top: 20px;
            justify-content: center;
            padding-right: 0;
          }
          .member-insight-badge {
            margin-left: 0 !important;
          }
        }

        .bento-timeline-row-3 {
          display: grid;
          grid-template-columns: 70px 1fr 1fr;
        }

        @media (max-width: 640px) {
          .bento-card {
            padding: 24px 20px;
          }
          .bento-timeline-row-3 {
            grid-template-columns: 1fr;
          }
        }
      `}</style>
    </section>
  )
}
