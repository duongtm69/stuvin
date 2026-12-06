/**
 * packages/auth/src/system-context.ts
 *
 * SystemContext pattern — dành cho BullMQ workers và service-to-service calls.
 * Xem ARCHITECTURE.md § 13 để hiểu toàn bộ thiết kế.
 *
 * QUAN TRỌNG — 2 điều bắt buộc khi dùng SystemContext:
 *
 * 1. organizationId PHẢI lấy từ event payload (không được dùng hardcoded hay optional).
 *    Sai: createSystemContext('org_all', ...)        ← không tồn tại, nhưng TypeScript không chặn
 *    Đúng: createSystemContext(event.organizationId, ...)  ← từ event cụ thể
 *
 * 2. userId sẽ là 'system:<processName>' — audit log ghi đúng process name,
 *    không bị mất dấu vết dù không có user thật.
 *
 * Tenant isolation: organizationId bắt buộc trong type + runtime validation
 * → Prisma tenant extension inject đúng WHERE organizationId = ? cho mọi query.
 */

export interface SystemContext {
  readonly organizationId: string
  readonly userId: string           // 'system:payroll-worker', 'system:rrule-materializer', ...
  readonly role: 'SYSTEM'
  readonly systemProcess: string    // human-readable process name cho audit
  readonly permissions: string[]
}

// Danh sách process names hợp lệ — TypeScript literal union để tránh typo
export type SystemProcessName =
  | 'payroll-worker'
  | 'rrule-materializer'
  | 'notification-sender'
  | 'audit-archiver'

/**
 * createSystemContext — factory cho SystemContext.
 *
 * @param organizationId - PHẢI là org cụ thể từ event payload.
 *   Không được dùng hằng số hay global org. TypeScript bắt buộc non-empty string.
 * @param processName - Tên process để lưu vào audit log (lockedBy, recordedBy, ...).
 * @param requiredPermissions - Caller khai báo rõ permission nào cần.
 *   Không load từ DB — đây là "trust-on-creation" cho system processes.
 *
 * @throws Error nếu organizationId rỗng — runtime guard bổ sung cho TypeScript
 */
export function createSystemContext(
  organizationId: string,
  processName: SystemProcessName,
  requiredPermissions: string[],
): SystemContext {
  // Runtime guard — TypeScript không chặn được string rỗng hay 'undefined' string
  if (!organizationId || organizationId.trim() === '') {
    throw new Error(
      `createSystemContext: organizationId must be a specific organization ID, ` +
      `not empty. Process: ${processName}. ` +
      `Did you forget to extract organizationId from the event payload?`,
    )
  }

  return Object.freeze({
    organizationId,
    userId: `system:${processName}`,
    role: 'SYSTEM' as const,
    systemProcess: processName,
    permissions: [...requiredPermissions], // copy — caller không thể push() vào
  })
}
