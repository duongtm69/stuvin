import React from "react"
import Link from "next/link"
import type { Metadata } from "next"
import { getLocale } from "next-intl/server"
import {
  Sparkle,
  ArrowRight,
} from "@phosphor-icons/react/dist/ssr"
import { PublicNavbar } from "@/components/marketing/navbar"
import { PublicFooter } from "@/components/marketing/footer"
import { PublicPreFooterCTA } from "@/components/marketing/pre-footer-cta"

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale()
  const isVi = locale !== "en"
  return {
    title: isVi
      ? "Cẩm Nang & Báo Cáo Ngành Studio | STUVIN Platform"
      : "Studio Guides & Industry Reports | STUVIN Platform",
    description: isVi
      ? "Thư viện kiến thức thực chiến, cẩm nang mở phòng tập Yoga & Pilates và các báo cáo phân tích thị trường Boutique Fitness tại Việt Nam."
      : "Practical playbooks, Yoga & Pilates studio launch guides, and Boutique Fitness market reports from STUVIN.",
  }
}

export default async function GuidesPage() {
  const locale = await getLocale()
  const isVi = locale !== "en"

  const guides = isVi
    ? [
        {
          category: "Cẩm nang Mở Studio",
          title: "Cẩm Nang Mở Phòng Tập Yoga & Pilates Thành Công Từ 0 Đến 1",
          desc: "Bộ hướng dẫn chi tiết từng bước: Khảo sát địa điểm, tính toán diện tích thảm/máy Reformer, dự trù ngân sách và kế hoạch hoàn vốn trong 12 tháng.",
          tag: "Ebook Miễn phí",
          readTime: "15 phút đọc",
          href: "/blog",
        },
        {
          category: "Tối ưu Vận hành",
          title: "12 Chiến Lược Giữ Chân Hội Viên Đạt Tỷ Lệ Gia Hạn Trên 75%",
          desc: "Bí quyết biến khách hàng trải nghiệm thành hội viên trung thành lâu năm. Các mẫu kịch bản nhắn tin Zalo tự động và chính sách tích điểm đổi quà hiệu quả.",
          tag: "Báo cáo Thực chiến",
          readTime: "10 phút đọc",
          href: "/blog",
        },
        {
          category: "Báo cáo Thị trường",
          title: "Báo Cáo Xu Hướng Boutique Fitness & Wellness Việt Nam 2026",
          desc: "Dữ liệu phân tích hành vi người tập, mức chi tiêu trung bình theo từng bộ môn và sự dịch chuyển từ phòng Gym truyền thống sang mô hình Boutique Studio.",
          tag: "Báo cáo 2026",
          readTime: "20 phút đọc",
          href: "/blog",
        },
        {
          category: "Checklist Quản trị",
          title: "Bộ Checklist 50 Hạng Mục Cần Chuẩn Bị Trước Ngày Khai Trương",
          desc: "Đảm bảo không bỏ sót bất kỳ quy trình nào: Hợp đồng hội viên, mẫu tính lương huấn luyện viên, cấu hình điểm danh VietQR và đào tạo nhân viên lễ tân.",
          tag: "Tài liệu Tải về",
          readTime: "File mẫu Excel & PDF",
          href: "/blog",
        },
      ]
    : [
        {
          category: "Studio Launch Playbook",
          title: "The 0-to-1 Guide to Launching a Successful Yoga & Pilates Studio",
          desc: "Step-by-step blueprint covering site selection, mat and Reformer floor planning, startup budgeting, and a 12-month payback roadmap.",
          tag: "Free Ebook",
          readTime: "15 min read",
          href: "/blog",
        },
        {
          category: "Operations",
          title: "12 Member Retention Strategies to Achieve 75%+ Renewal Rates",
          desc: "Turn trial visitors into long-term members with automated messaging workflows, milestone check-ins, and effective loyalty rewards.",
          tag: "Field Report",
          readTime: "10 min read",
          href: "/blog",
        },
        {
          category: "Market Report",
          title: "2026 Boutique Fitness & Wellness Industry Trends Report",
          desc: "Data-driven insights into student booking habits, average spend by discipline, and the shift from big-box gyms to boutique studios.",
          tag: "2026 Report",
          readTime: "20 min read",
          href: "/blog",
        },
        {
          category: "Operations Checklist",
          title: "The 50-Point Pre-Opening Studio Launch Checklist",
          desc: "Leave nothing behind before opening day: member agreements, instructor payroll templates, QR check-in setup, and front-desk training.",
          tag: "Downloadable Pack",
          readTime: "Excel & PDF Templates",
          href: "/blog",
        },
      ]

  return (
    <div style={{ backgroundColor: "#0F172A", minHeight: "100vh", color: "#0F172A" }}>
      <PublicNavbar />

      <div
        id="curtain-upper"
        style={{
          position: "relative",
          zIndex: 10,
          backgroundColor: "#FFFFFF",
          borderBottomLeftRadius: "44px",
          borderBottomRightRadius: "44px",
          boxShadow: "0 32px 64px -16px rgba(0, 0, 0, 0.45)",
          overflow: "hidden",
        }}
      >
        <main style={{ paddingTop: "150px", paddingBottom: "100px" }}>
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-20">
            <div className="text-center max-w-3xl mx-auto space-y-6">
              <div
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  padding: "6px 14px",
                  borderRadius: "9999px",
                  backgroundColor: "#F0FDFA",
                  border: "1px solid #CCFBF1",
                  color: "#0D9488",
                  fontSize: "12px",
                  fontWeight: 800,
                  textTransform: "uppercase",
                  letterSpacing: "0.06em",
                  fontFamily: "var(--font-inter)",
                }}
              >
                <Sparkle size={14} weight="fill" />
                <span>
                  {isVi
                    ? "THƯ VIỆN CẨM NANG & BÁO CÁO CHUYÊN SÂU"
                    : "STUDIO PLAYBOOKS & INDUSTRY REPORTS"}
                </span>
              </div>

              <h1
                style={{
                  fontFamily: "var(--font-manrope)",
                  fontSize: "clamp(34px, 4.5vw, 52px)",
                  fontWeight: 800,
                  color: "#0F172A",
                  lineHeight: 1.15,
                  letterSpacing: "-0.03em",
                }}
              >
                {isVi ? "Kiến Thức Thực Chiến Cho " : "Practical Playbooks for "}
                <span
                  style={{
                    background: "linear-gradient(135deg, #0D9488 0%, #2DD4BF 100%)",
                    WebkitBackgroundClip: "text",
                    WebkitTextFillColor: "transparent",
                  }}
                >
                  {isVi ? "Chủ Studio Thành Công" : "Successful Studio Owners"}
                </span>
              </h1>

              <p
                style={{
                  fontSize: "18px",
                  lineHeight: 1.6,
                  color: "#475569",
                  fontFamily: "var(--font-inter)",
                  fontWeight: 400,
                }}
              >
                {isVi
                  ? "Tổng hợp các tài liệu, cẩm nang quản trị và báo cáo phân tích chuyên sâu được đúc kết từ kinh nghiệm đồng hành cùng hơn 500+ studio thể thao và phong cách sống tại Việt Nam."
                  : "A curated library of operational guides, checklists, and market research distilled from partnering with 500+ fitness and lifestyle studios."}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              {guides.map((g, idx) => (
                <div
                  key={idx}
                  style={{
                    backgroundColor: "#FFFFFF",
                    border: "1px solid #E2E8F0",
                    borderRadius: "24px",
                    padding: "36px",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    boxShadow: "0 4px 6px -1px rgba(0, 0, 0, 0.04)",
                  }}
                >
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <span
                        style={{
                          fontSize: "12px",
                          fontWeight: 800,
                          color: "#0D9488",
                          backgroundColor: "#F0FDFA",
                          padding: "4px 12px",
                          borderRadius: "6px",
                          textTransform: "uppercase",
                        }}
                      >
                        {g.category}
                      </span>
                      <span style={{ fontSize: "13px", color: "#94A3B8" }}>{g.readTime}</span>
                    </div>

                    <h3
                      style={{
                        fontFamily: "var(--font-manrope)",
                        fontSize: "22px",
                        fontWeight: 800,
                        color: "#0F172A",
                        lineHeight: 1.3,
                      }}
                    >
                      {g.title}
                    </h3>

                    <p style={{ fontSize: "15px", color: "#64748B", lineHeight: 1.6 }}>
                      {g.desc}
                    </p>
                  </div>

                  <div className="pt-6 border-t border-slate-100 mt-6 flex items-center justify-between">
                    <span style={{ fontSize: "13px", fontWeight: 600, color: "#475569" }}>
                      {g.tag}
                    </span>
                    <Link
                      href={g.href}
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "6px",
                        color: "#0D9488",
                        fontWeight: 700,
                        fontSize: "14px",
                        textDecoration: "none",
                      }}
                    >
                      <span>{isVi ? "Đọc bài viết liên quan" : "Read related articles"}</span>
                      <ArrowRight size={16} weight="bold" />
                    </Link>
                  </div>
                </div>
              ))}
            </div>

            <div
              style={{
                backgroundColor: "#0F172A",
                borderRadius: "24px",
                padding: "40px",
                color: "#FFFFFF",
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                gap: "24px",
              }}
            >
              <div className="space-y-2 max-w-xl">
                <h3
                  style={{
                    fontFamily: "var(--font-manrope)",
                    fontSize: "24px",
                    fontWeight: 800,
                    color: "#FFFFFF",
                  }}
                >
                  {isVi
                    ? "Khám Phá Toàn Bộ Bài Viết Trên STUVIN Blog"
                    : "Explore All Articles on the STUVIN Blog"}
                </h3>
                <p style={{ fontSize: "15px", color: "#94A3B8", margin: 0 }}>
                  {isVi
                    ? "Cập nhật các mẹo thực tế hàng tuần về quản lý học viên, tối ưu lịch dạy và tự động hóa doanh thu studio."
                    : "Weekly practical tips on student retention, class scheduling, and automating studio revenue."}
                </p>
              </div>

              <Link
                href="/blog"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "8px",
                  padding: "14px 28px",
                  backgroundColor: "#2DD4BF",
                  color: "#0F172A",
                  borderRadius: "12px",
                  fontSize: "15px",
                  fontWeight: 700,
                  textDecoration: "none",
                }}
              >
                <span>{isVi ? "Xem tất cả bài viết Blog" : "View all blog articles"}</span>
                <ArrowRight size={18} weight="bold" />
              </Link>
            </div>
          </div>
        </main>
      </div>

      <PublicPreFooterCTA />
      <PublicFooter />
    </div>
  )
}
