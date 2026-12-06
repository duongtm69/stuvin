# STUVIN Engineering & Coding Guidelines

## 1. BRAND CAPITALIZATION RULE (CRITICAL & ABSOLUTE)

> [!IMPORTANT]
> **TÊN THƯƠNG HIỆU STUVIN BẮT BUỘC PHẢI VIẾT HOA TOÀN BỘ CHỮ: "STUVIN".**
> - KHÔNG BAO GIỜ viết "Stuvin", "stuvin" trong bất kỳ văn bản giao diện người dùng (UI text), tiêu đề (page titles), nhãn nút (buttons), thông báo (notifications), email, modal, tài liệu hay chú thích nào.
> - Bắt buộc hiển thị chuẩn: **STUVIN** (ví dụ: `STUVIN Studio`, `Recommend STUVIN to a business`, `Powered by STUVIN`, `Welcome to STUVIN!`, `STUVIN Marketing`, `Hỗ trợ khách hàng STUVIN`).
> - *Ngoại lệ kỹ thuật duy nhất:* Tên gói npm (`@stuvin/*`), domain (`stuvin.com`), database name (`stuvin_dev`), URL slug/paths kỹ thuật, hoặc tên biến/mã code bắt buộc theo chuẩn ngôn ngữ (ví dụ: `sendStuvinEmail`). Tất cả text hiển thị ra ngoài cho người dùng 100% phải là **STUVIN**.

## 2. PRODUCTION STANDARDS
- Không mock data: Tất cả tính năng đều kết nối PostgreSQL thật qua Prisma và API tenant context.
- Đảm bảo tương thích chuẩn STUVIN cho các luồng nghiệp vụ Studio, Class, Appointments, POS, Marketing, Customer Referrals.
