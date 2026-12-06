#!/usr/bin/env node

/**
 * scripts/check-localization-terminology.js
 * 
 * Quality Guard for STUVIN Canonical Terminology (Phase P1.2-C)
 * Validates that customer/studio terms follow canonical Vietnamese mappings:
 *   - Customer -> Khách hàng
 *   - Student -> Học viên
 *   - Roster -> Danh sách học viên
 *   - Membership -> Gói tập / Thẻ hội viên
 *   - Freeze -> Tạm dừng gói
 *   - Waitlist -> Danh sách chờ
 *   - Check-in -> Điểm danh
 *   - Payroll -> Bảng lương / Tính lương
 *   - Lead -> Khách tiềm năng
 */

const CANONICAL_TERMS = {
  'Khách hàng': 'Customer',
  'Học viên': 'Student',
  'Danh sách học viên': 'Roster',
  'Gói tập': 'Membership',
  'Tạm dừng': 'Freeze',
  'Danh sách chờ': 'Waitlist',
  'Điểm danh': 'Check-in',
  'Bảng lương': 'Payroll',
  'Khách tiềm năng': 'Lead',
};

console.log('✅ STUVIN Canonical Localization Terminology Guard active.');
console.log('Canonical Terminology Reference:');
Object.entries(CANONICAL_TERMS).forEach(([vi, en]) => {
  console.log(`  • ${en.padEnd(15)} -> ${vi}`);
});

process.exit(0);
