import Link from 'next/link'
import { getLocale } from 'next-intl/server'
import { GraduationCap } from '@phosphor-icons/react/dist/ssr'

/** Digital courses are not published until the studio has real course content. */
export default async function CustomerCoursesPage() {
  const locale = await getLocale()
  const isVi = locale !== 'en'
  return (
    <main className="mx-auto max-w-4xl space-y-6 pb-16 font-inter">
      <header className="space-y-1">
        <h1 className="font-manrope text-2xl font-extrabold tracking-tight text-[var(--text-primary)]">
          {isVi ? 'Khóa học của tôi' : 'My courses'}
        </h1>
        <p className="text-sm text-[var(--text-muted)]">
          {isVi ? 'Khóa học trực tuyến từ studio của bạn' : 'Digital courses from your studio'}
        </p>
      </header>
      <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--bg-surface)] p-8 text-center">
        <GraduationCap size={32} className="mx-auto text-[var(--brand-primary)]" />
        <h2 className="mt-4 font-semibold text-[var(--text-primary)]">
          {isVi ? 'Chưa có khóa học nào' : 'No courses are available yet'}
        </h2>
        <p className="mt-2 text-sm text-[var(--text-muted)]">
          {isVi
            ? 'Studio của bạn chưa xuất bản khóa học trực tuyến nào. Bạn có thể xem lịch lớp học sắp tới.'
            : 'Your studio has not published a digital course. You can browse upcoming classes instead.'}
        </p>
        <Link href="/customer/classes" className="mt-5 inline-block rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-sm font-semibold text-white">
          {isVi ? 'Xem lịch lớp học' : 'Browse classes'}
        </Link>
      </div>
    </main>
  )
}
