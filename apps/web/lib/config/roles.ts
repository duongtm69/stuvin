/**
 * apps/web/lib/config/roles.ts
 *
 * STUVIN Role Display System — STUVIN parity
 *
 * Maps internal DB Role enum values to display names, colors, and nav access levels.
 * Strategy: Keep DB enum as-is (OWNER/ADMIN/TEACHER/RECEPTIONIST),
 * display STUVIN-style names (Admin/Operator/Instructor/Front Desk) at UI layer.
 */

export type StaffRoleKey = 'ADMIN' | 'OPERATOR' | 'FRONT_DESK' | 'INSTRUCTOR'

export interface RoleDisplay {
  /** Display name shown to users */
  label: string
  /** Short description */
  description: string
  /** Tailwind color class base (e.g. 'purple') */
  color: 'purple' | 'blue' | 'green' | 'amber' | 'slate'
  /** Phosphor icon name */
  iconName: string
  /** Whether this is a default system role */
  isDefault: boolean
  /** Whether this role requires MFA */
  requiresMFA: boolean
  /** Dashboard redirect path */
  dashboardPath: string
  /** Dashboard category: shared studio vs dedicated customer */
  dashboardType: 'studio' | 'customer'
}

export const ROLE_DISPLAY: Record<StaffRoleKey, RoleDisplay> = {
  ADMIN: {
    label: 'Admin',
    description: 'Toàn quyền quản trị Studio (Owner-equivalent, full settings access)',
    color: 'purple',
    iconName: 'ShieldCheck',
    isDefault: true,
    requiresMFA: true,
    dashboardPath: '/dashboard',
    dashboardType: 'studio',
  },
  OPERATOR: {
    label: 'Operator',
    description: 'Quản lý vận hành toàn diện (OPERATOR = ADMIN - settings.*, giới hạn Studio Settings)',
    color: 'blue',
    iconName: 'Buildings',
    isDefault: true,
    requiresMFA: true,
    dashboardPath: '/dashboard',
    dashboardType: 'studio',
  },
  FRONT_DESK: {
    label: 'Front Desk',
    description: 'Lễ tân / Vận hành tiếp đón (check-in, đặt chỗ, POS, tiếp đón khách)',
    color: 'amber',
    iconName: 'Headset',
    isDefault: true,
    requiresMFA: false,
    dashboardPath: '/dashboard',
    dashboardType: 'studio',
  },
  INSTRUCTOR: {
    label: 'Instructor',
    description: 'Huấn luyện viên (chung Studio dashboard, lịch dạy, điểm danh, học viên)',
    color: 'green',
    iconName: 'ChalkboardTeacher',
    isDefault: true,
    requiresMFA: false,
    dashboardPath: '/dashboard',
    dashboardType: 'studio',
  },
}

/** Canonical URL slug for a role */
export function getRoleSlug(roleKey: string): string {
  const upper = roleKey.toUpperCase()
  if (upper === 'ADMIN' || upper === 'OWNER') return 'admin'
  if (upper === 'OPERATOR' || upper === 'MANAGER') return 'operator'
  if (upper === 'FRONT_DESK' || upper === 'FRONTDESK' || upper === 'RECEPTIONIST' || upper === 'STAFF') return 'front-desk'
  if (upper === 'INSTRUCTOR' || upper === 'TEACHER') return 'instructor'
  return roleKey.toLowerCase().replace(/_/g, '-')
}

/** Resolve canonical slug or legacy DB key to internal DB Role key */
export function resolveRoleKey(slugOrKey: string): StaffRoleKey | string {
  const s = slugOrKey.trim().toLowerCase().replace(/_/g, '-')
  if (s === 'admin' || s === 'owner') return 'ADMIN'
  if (s === 'operator' || s === 'manager') return 'OPERATOR'
  if (s === 'instructor' || s === 'teacher') return 'INSTRUCTOR'
  if (s === 'front-desk' || s === 'frontdesk' || s === 'receptionist' || s === 'staff') return 'FRONT_DESK'
  return slugOrKey
}

/** Get role display info by DB key, with safe fallback */
export function getRoleDisplay(role: string): RoleDisplay {
  const resolved = resolveRoleKey(role) as StaffRoleKey
  return (
    ROLE_DISPLAY[resolved] ??
    ROLE_DISPLAY[role as StaffRoleKey] ?? {
      label: role,
      description: 'Custom role',
      color: 'slate',
      iconName: 'User',
      isDefault: false,
      requiresMFA: false,
      dashboardPath: '/dashboard',
      dashboardType: 'studio',
    }
  )
}

/** Badge color classes for role */
export function getRoleBadgeClasses(role: string): { bg: string; text: string; border: string } {
  const display = getRoleDisplay(role)
  const c = display.color
  const map: Record<string, { bg: string; text: string; border: string }> = {
    purple: {
      bg: 'bg-purple-500/15',
      text: 'text-purple-300',
      border: 'border-purple-500/30',
    },
    blue: {
      bg: 'bg-blue-500/15',
      text: 'text-blue-300',
      border: 'border-blue-500/30',
    },
    green: {
      bg: 'bg-green-500/15',
      text: 'text-green-300',
      border: 'border-green-500/30',
    },
    amber: {
      bg: 'bg-amber-500/15',
      text: 'text-amber-300',
      border: 'border-amber-500/30',
    },
    slate: {
      bg: 'bg-slate-500/15',
      text: 'text-slate-300',
      border: 'border-slate-500/30',
    },
  }
  return map[c] ?? map['slate']!
}

/** All 4 default staff roles in display order (matching Founder RBAC Lock) */
export const DEFAULT_STAFF_ROLES: StaffRoleKey[] = [
  'ADMIN',
  'OPERATOR',
  'FRONT_DESK',
  'INSTRUCTOR',
]

/** All system roles in display order */
export const ALL_DEFAULT_ROLES: StaffRoleKey[] = [
  'ADMIN',
  'OPERATOR',
  'FRONT_DESK',
  'INSTRUCTOR',
]

/**
 * Permission groups matching STUVIN "Create new role" form.
 * Each group maps to a set of permissionKey prefixes.
 */
export const PERMISSION_GROUPS = [
  { key: 'global',         label: 'Global',            requiresMFA: false },
  { key: 'home',           label: 'Home',              requiresMFA: false },
  { key: 'inbox',          label: 'Inbox',             requiresMFA: true  },
  { key: 'onboarding',     label: 'Onboarding',        requiresMFA: false },
  { key: 'pos',            label: 'Point of sale',     requiresMFA: false },
  { key: 'class',          label: 'Classes',           requiresMFA: false },
  { key: 'appointment',    label: 'Appointments',      requiresMFA: false },
  { key: 'community',      label: 'Community',         requiresMFA: false },
  { key: 'media',          label: 'On-demand',         requiresMFA: false },
  { key: 'membership',     label: 'Memberships',       requiresMFA: false },
  { key: 'marketing',      label: 'Marketing',         requiresMFA: true  },
  { key: 'analytics',      label: 'Analytics',         requiresMFA: false },
  { key: 'customer',       label: 'Customers',         requiresMFA: false },
  { key: 'customer_document', label: 'Customer documents', requiresMFA: false },
  { key: 'org.settings',   label: 'Studio set-up',     requiresMFA: true  },
  { key: 'org.apps',       label: 'Apps & Integrations', requiresMFA: true },
  { key: 'org.members',    label: 'Settings',          requiresMFA: true  },
  { key: 'finance',        label: 'Reports',           requiresMFA: false },
  { key: 'payroll',        label: 'Financials',        requiresMFA: false },
] as const
