import React from 'react'
import Link from 'next/link'
import type { Metadata } from 'next'
import { cookies } from 'next/headers'
import {
  Sparkle,
  ArrowRight,
  CheckCircle,
} from '@phosphor-icons/react/dist/ssr'
import { PublicNavbar } from '@/components/marketing/navbar'
import { PublicFooter } from '@/components/marketing/footer'
import { PublicPreFooterCTA } from '@/components/marketing/pre-footer-cta'
import { STUDIO_SOLUTIONS } from '@/lib/marketing-data'

export async function generateMetadata(): Promise<Metadata> {
  const cookieStore = await cookies()
  const locale = cookieStore.get('stuvin_locale')?.value === 'en' ? 'en' : 'vi'
  const isVi = locale === 'vi'
  return {
    title: isVi
      ? 'Giải Pháp Quản Trị Theo Mô Hình Studio | STUVIN Platform'
      : 'Studio Management Solutions by Modality | STUVIN Platform',
    description: isVi
      ? 'Khám phá các giải pháp phần mềm quản lý chuyên biệt theo từng bộ môn: Yoga, Pilates, Dance, Cycling, Boxing, Barre, Bootcamp, Gym & Chuỗi nhượng quyền.'
      : 'Explore specialized studio management software tailored for Yoga, Pilates, Dance, Cycling, Boxing, Barre, Bootcamp, PT, and Multi-location Franchises.',
  }
}

export default async function StudiosDirectoryPage() {
  const cookieStore = await cookies()
  const locale = cookieStore.get('stuvin_locale')?.value === 'en' ? 'en' : 'vi'
  const isVi = locale === 'vi'

  const studios = Object.values(STUDIO_SOLUTIONS).map((studio) => {
    const localized = isVi ? studio.vi : studio.en
    return {
      ...studio,
      ...localized,
    }
  })

  return (
    <div style={{ backgroundColor: '#0F172A', minHeight: '100vh', color: '#0F172A' }}>
      <PublicNavbar />

      {/* ========================================================================= */}
      {/* UPPER CURTAIN SHEET (Lifts off to reveal sticky pre-footer CTA below)     */}
      {/* ========================================================================= */}
      <div
        id="curtain-upper"
        style={{
          position: 'relative',
          zIndex: 10,
          backgroundColor: '#FFFFFF',
          borderBottomLeftRadius: '44px',
          borderBottomRightRadius: '44px',
          boxShadow: '0 32px 64px -16px rgba(0, 0, 0, 0.45)',
          overflow: 'hidden',
        }}
      >
        <main style={{ paddingTop: '160px', paddingBottom: '100px' }}>
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-16">
            {/* Header Section */}
            <div className="text-center max-w-3xl mx-auto space-y-5">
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
                <span>{isVi ? 'CHUYÊN BIỆT THEO MÔ HÌNH STUDIO' : 'PURPOSE-BUILT BY STUDIO MODALITY'}</span>
              </div>

              <h1
                style={{
                  fontFamily: 'var(--font-manrope)',
                  fontSize: 'clamp(36px, 4.5vw, 54px)',
                  fontWeight: 800,
                  color: '#0F172A',
                  letterSpacing: '-0.03em',
                  lineHeight: 1.15,
                }}
              >
                {isVi ? 'Đa dạng bộ môn, một nền tảng vận hành chuẩn mực' : 'Multiple Disciplines, One Unified Operating Standard'}
              </h1>

              <p
                style={{
                  fontFamily: 'var(--font-inter)',
                  fontSize: '18px',
                  color: '#475569',
                  lineHeight: 1.6,
                }}
              >
                {isVi
                  ? 'Mỗi bộ môn boutique fitness có đặc thù vận hành riêng biệt. STUVIN được thiết kế sâu theo từng quy trình ca học, máy móc và trải nghiệm học viên của bạn.'
                  : 'Every boutique fitness modality has unique scheduling, capacity, and hospitality workflows. STUVIN is meticulously tailored to your business model.'}
              </p>
            </div>

            {/* Grid of 10 Studios */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
              {studios.map((studio) => (
                <Link
                  key={studio.slug}
                  href={`/studios/${studio.slug}`}
                  className="group flex flex-col justify-between p-8 rounded-[28px] border border-slate-200/80 bg-[#FAFBFB] hover:bg-white hover:border-[#2DD4BF] hover:shadow-xl transition-all duration-300 relative focus:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
                >
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <span
                        style={{
                          fontFamily: 'var(--font-inter)',
                          color: '#0D9488',
                          backgroundColor: '#CCFBF1',
                          border: '1px solid #99F6E4',
                        }}
                        className="inline-block px-3 py-1 rounded-[6px] text-xs font-bold tracking-wide"
                      >
                        {studio.category || 'Boutique Fitness'}
                      </span>
                      <span className="text-xs font-semibold text-slate-400 group-hover:text-teal-600 transition-colors flex items-center gap-1">
                        {isVi ? 'Chi tiết' : 'Explore'}
                        <ArrowRight size={14} className="group-hover:translate-x-1 transition-transform" />
                      </span>
                    </div>

                    <h2
                      style={{ fontFamily: 'var(--font-manrope)' }}
                      className="text-2xl font-extrabold text-[#0F172A] group-hover:text-teal-700 transition-colors"
                    >
                      {studio.name}
                    </h2>

                    <p
                      style={{ fontFamily: 'var(--font-inter)' }}
                      className="text-sm text-[#475569] leading-relaxed line-clamp-3"
                    >
                      {studio.description}
                    </p>
                  </div>

                  <div className="pt-6 mt-6 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500 font-medium">
                    <div className="flex items-center gap-1.5 text-teal-700 font-semibold">
                      <CheckCircle size={15} weight="fill" className="text-teal-600" />
                      <span>{studio.stats?.growthLabel || (isVi ? 'Tăng trưởng doanh thu' : 'Revenue Growth')}</span>
                    </div>
                    <span className="font-extrabold text-sm text-[#0F172A]">{studio.stats?.growth || '+100%'}</span>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        </main>
      </div>

      {/* ========================================================================= */}
      {/* PRE-FOOTER CTA (STICKY REVEAL CURTAIN)                                    */}
      {/* ========================================================================= */}
      <div id="wrap-footer-reveal" style={{ position: 'sticky', bottom: 0, zIndex: 1 }}>
        <PublicPreFooterCTA
          variant="centered-dark"
          bgImage={null}
          title={isVi ? 'Trải nghiệm giải pháp quản lý chuyên biệt cho studio của bạn' : 'Experience Purpose-Built Management for Your Studio'}
          subtitle={isVi ? 'Khám phá vì sao hàng trăm chủ studio yoga, pilates và fitness tin chọn STUVIN để mở rộng quy mô.' : 'Discover why hundreds of yoga, pilates, and fitness founders scale with STUVIN.'}
          ctaText={isVi ? 'Bắt đầu miễn phí' : 'Get Started Free'}
          ctaHref="/register"
          isHomepage={false}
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
