import { type TenantContext, MarketingPermissionDeniedError } from './types.ts'
import { AutomationPermissionDeniedError } from './automation/types.ts'

function hasWildcard(ctx: TenantContext): boolean {
  return ctx.permissions.includes('*') || ctx.permissions.includes('org.admin')
}

export function assertCanReadMarketing(ctx: TenantContext): void {
  if (hasWildcard(ctx) || ctx.permissions.includes('marketing.read')) return
  throw new MarketingPermissionDeniedError('Missing required permission: marketing.read')
}

export function assertCanWriteMarketing(ctx: TenantContext): void {
  if (hasWildcard(ctx) || ctx.permissions.includes('marketing.write')) return
  throw new MarketingPermissionDeniedError('Missing required permission: marketing.write')
}

export function assertCanConvertLead(ctx: TenantContext): void {
  if (hasWildcard(ctx) || ctx.permissions.includes('lead.convert') || ctx.permissions.includes('marketing.write')) return
  throw new MarketingPermissionDeniedError('Missing required permission: lead.convert')
}

export function assertCanManageConsent(ctx: TenantContext): void {
  if (hasWildcard(ctx) || ctx.permissions.includes('marketing_consent.manage') || ctx.permissions.includes('marketing.write')) return
  throw new MarketingPermissionDeniedError('Missing required permission: marketing_consent.manage')
}

export function assertCanSendMarketing(ctx: TenantContext): void {
  if (hasWildcard(ctx) || ctx.permissions.includes('marketing.send') || ctx.permissions.includes('marketing.manage') || ctx.permissions.includes('marketing.write')) return
  throw new MarketingPermissionDeniedError('Missing required permission: marketing.send')
}

// -------------------------------------------------------------
// Phase 3.8: Automation Permissions
// -------------------------------------------------------------
export function assertCanReadAutomation(ctx: TenantContext): void {
  if (hasWildcard(ctx) || ctx.permissions.includes('automation.read') || ctx.permissions.includes('marketing.read')) return
  throw new AutomationPermissionDeniedError('Missing required permission: automation.read')
}

export function assertCanManageAutomation(ctx: TenantContext): void {
  if (hasWildcard(ctx) || ctx.permissions.includes('automation.manage') || ctx.permissions.includes('marketing.write') || ctx.permissions.includes('marketing.manage')) return
  throw new AutomationPermissionDeniedError('Missing required permission: automation.manage')
}

export function assertCanPublishAutomation(ctx: TenantContext): void {
  if (hasWildcard(ctx) || ctx.permissions.includes('automation.publish') || ctx.permissions.includes('marketing.manage') || ctx.permissions.includes('marketing.write')) return
  throw new AutomationPermissionDeniedError('Missing required permission: automation.publish')
}

export function assertCanExecuteAutomation(ctx: TenantContext): void {
  if (hasWildcard(ctx) || ctx.permissions.includes('automation.execute') || ctx.permissions.includes('marketing.send') || ctx.permissions.includes('marketing.manage')) return
  throw new AutomationPermissionDeniedError('Missing required permission: automation.execute')
}
