'use client'

import { useLocale } from 'next-intl'

export function PublicStatsSection() {
  const locale = useLocale()

  const heading = locale === 'vi' ? 'Uy tín được chứng thực qua số liệu' : 'Trust our track record'

  const statsRow1 = [
    {
      value: '81%',
      label:
        locale === 'vi'
          ? 'Tăng trưởng doanh thu trung bình sau 1 năm'
          : 'Revenue increase on average after one year',
    },
    {
      value: '99,94%',
      label: locale === 'vi' ? 'Thời gian uptime nền tảng' : 'Platform uptime',
    },
    {
      value: locale === 'vi' ? '< 10 phút' : '< 10 mins',
      label:
        locale === 'vi'
          ? 'Thời gian phản hồi hỗ trợ trung bình'
          : 'Support response time on average',
    },
  ]

  const statsRow2 = [
    {
      value: '138%',
      label:
        locale === 'vi'
          ? 'Tăng trưởng thành viên hoạt động sau 1 năm'
          : 'More active members on average after one year',
    },
    {
      value: '3,500+',
      label: locale === 'vi' ? 'Người dùng trên toàn cầu' : 'Global users',
    },
  ]

  return (
    <div style={{ backgroundColor: '#FFFFFF' }}>
      <section
        id="stats"
        style={{
          background: 'linear-gradient(180deg, #0F172A 0%, #0B0F19 100%)',
          color: 'white',
          padding: '96px 24px 100px',
          borderTopLeftRadius: '44px',
          borderTopRightRadius: '44px',
          overflow: 'hidden',
          position: 'relative',
        }}
      >
        <div style={{ maxWidth: '1200px', margin: '0 auto' }}>
          {/* Section Heading */}
          <div style={{ textAlign: 'center', marginBottom: '52px' }}>
            <h2
              style={{
                fontFamily: 'var(--font-manrope)',
                fontSize: 'clamp(32px, 4vw, 46px)',
                fontWeight: 800,
                color: '#FFFFFF',
                letterSpacing: '-0.025em',
                lineHeight: 1.2,
                margin: 0,
              }}
            >
              {heading}
            </h2>
          </div>

          {/* Cards Layout: 2 Rows (3 on row 1, 2 on row 2) */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '24px',
              alignItems: 'center',
            }}
          >
            {/* Row 1: 3 cards */}
            <div
              className="stats-row"
              style={{
                display: 'flex',
                justifyContent: 'center',
                gap: '24px',
                flexWrap: 'wrap',
                width: '100%',
              }}
            >
              {statsRow1.map((item) => (
                <div key={item.label} className="stats-card">
                  <div className="stats-value">{item.value}</div>
                  <div className="stats-label">{item.label}</div>
                </div>
              ))}
            </div>

            {/* Row 2: 2 cards */}
            <div
              className="stats-row"
              style={{
                display: 'flex',
                justifyContent: 'center',
                gap: '24px',
                flexWrap: 'wrap',
                width: '100%',
              }}
            >
              {statsRow2.map((item) => (
                <div key={item.label} className="stats-card">
                  <div className="stats-value">{item.value}</div>
                  <div className="stats-label">{item.label}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <style jsx>{`
          .stats-card {
            background-color: #131B2E;
            border-radius: 20px;
            padding: 32px 28px;
            width: 296px;
            min-height: 168px;
            display: flex;
            flex-direction: column;
            justify-content: flex-start;
            text-align: left;
            box-shadow: 0 4px 20px rgba(0, 0, 0, 0.25);
            border: 1px solid rgba(255, 255, 255, 0.08);
            transition: transform 200ms ease, box-shadow 200ms ease, border-color 200ms ease;
          }

          .stats-card:hover {
            transform: translateY(-3px);
            box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
            border-color: rgba(45, 212, 191, 0.35);
          }

          .stats-value {
            font-family: var(--font-manrope);
            font-size: 38px;
            font-weight: 800;
            color: #2DD4BF;
            line-height: 1.1;
            margin-bottom: 16px;
            letter-spacing: -0.02em;
          }

          .stats-label {
            font-family: var(--font-inter);
            font-size: 14.5px;
            color: rgba(255, 255, 255, 0.82);
            font-weight: 450;
            line-height: 1.45;
            max-width: 220px;
          }

          @media (max-width: 960px) {
            .stats-card {
              width: calc(50% - 16px);
              min-width: 240px;
            }
          }

          @media (max-width: 560px) {
            .stats-card {
              width: 100%;
            }
          }
        `}</style>
      </section>
    </div>
  )
}
