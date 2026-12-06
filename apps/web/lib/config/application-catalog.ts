export type ApplicationPlan = 'FREE' | 'STARTER' | 'PRO' | 'SCALE'
export const TUITION_APPLICATION_ID = 'app-tuitions'
export const TUITION_APPLICATION_METADATA = { requiredPlan: 'FREE', name: 'Tuitions' } as const

export interface ApplicationMetadata {
  readonly requiredPlan: ApplicationPlan
  readonly name: string
  readonly comingSoon?: boolean
}

export const APPLICATION_PLAN_RANK = {
  FREE: 0, STARTER: 1, PRO: 2, PROFESSIONAL: 2, SCALE: 3, ENTERPRISE: 3,
} as const

const metadata: Readonly<Record<string, ApplicationMetadata>> = {
  'app-classes': { requiredPlan: 'FREE', name: 'Classes & Scheduling' },
  [TUITION_APPLICATION_ID]: TUITION_APPLICATION_METADATA,
  'app-appointments': { requiredPlan: 'FREE', name: 'Appointments' },
  'app-pos': { requiredPlan: 'FREE', name: 'POS Counter Register' },
  'app-self-checkin': { requiredPlan: 'FREE', name: 'Self Check-in Kiosk' },
  'app-community': { requiredPlan: 'STARTER', name: 'Community & Discussion Board' },
  'app-memberships': { requiredPlan: 'STARTER', name: 'Memberships & Recurring Billing' },
  'app-inbox': { requiredPlan: 'STARTER', name: 'Omnichannel Studio Inbox' },
  'app-payroll': { requiredPlan: 'STARTER', name: 'Instructor Payroll & Timesheets' },
  'app-leads': { requiredPlan: 'STARTER', name: 'Leads Management' },
  'app-intake-forms': { requiredPlan: 'STARTER', name: 'Intake Forms' },
  'app-belt-tracking': { requiredPlan: 'STARTER', name: 'Belt & Level Tracking', comingSoon: true },
  'app-referrals': { requiredPlan: 'STARTER', name: 'Customer Referrals' },
  'app-marketing-automations': { requiredPlan: 'PRO', name: 'Smart Marketing Automations' },
  'app-spotfiller': { requiredPlan: 'PRO', name: 'Spotfiller' },
  'app-analytics-pro': { requiredPlan: 'PRO', name: 'Advanced Analytics & Heatmaps' },
  'app-on-demand': { requiredPlan: 'PRO', name: 'On-Demand Video Library' },
  'app-reviews': { requiredPlan: 'PRO', name: 'Customer Reviews' },
  'app-automated-bookkeeping': { requiredPlan: 'PRO', name: 'Automated Bookkeeping' },
  'app-ai-support': { requiredPlan: 'PRO', name: 'AI Support Agent' },
  'app-custom-domain': { requiredPlan: 'SCALE', name: 'Custom Domain & White-Label Portal' },
}

export function getApplicationMetadata(appId: string): ApplicationMetadata | undefined {
  return Object.hasOwn(metadata, appId) ? metadata[appId] : undefined
}
