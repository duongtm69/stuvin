import { describe, it, expect } from 'vitest'
import * as fs from 'node:fs'
import * as path from 'node:path'

/**
 * EXEMPT_MODELS: Explicit reviewed exemption list.
 * Every model containing organizationId that is deliberately omitted from TENANT_MODELS
 * MUST be listed here with a detailed written rationale.
 */
const EXEMPT_MODELS: Record<string, string> = {
  EmailDispatch:
    'Dual-scope email journal: TENANT rows reference organizationId, ACCOUNT rows reference userId with organizationId null. EmailJournal establishes exactly one transaction-local tenant/account context on the app role; FORCE RLS and scope XOR CHECK enforce the boundary. Generic tenant injection cannot represent account password-reset email. Real PostgreSQL email-journal tests cover both scopes and cross-scope denial.',
  // P2.4 Control Plane Models: Cross-tenant operations models that optionally reference organizationId
  PlatformSupportCase:
    'P2.4 Workstream C: Platform-wide support case entity managed by platform admins. Optionally references organizationId for studio-specific inquiries.',
  PlatformApprovalRequest:
    'P2.4 Workstream H: Platform-wide dual-control approval queue for high-risk operations (refunds, adjustments). Optionally targets an organizationId.',
  PlatformPrivacyRequest:
    'P2.4 Workstream K: Platform-wide GDPR/PDP data subject request entity tracking cross-tenant exports and anonymizations.',
  NetworkPassCommand:
    'STUVIN Network Pass C1 command ledger: uses explicit non-bypass app transactions and participant-aware PostgreSQL RLS rather than generic tenant injection.',
  NetworkPassC2Command:
    'STUVIN Network Pass C2 eligibility command ledger: uses explicit non-bypass app transactions, command hashes, and participant-aware PostgreSQL RLS rather than generic tenant injection.',
}

describe('Tenant Models CI Invariant (S0-1)', () => {
  it('enforces that every Prisma model containing organizationId is registered in TENANT_MODELS or explicitly exempted', () => {
    const schemaPath = path.resolve(__dirname, '../prisma/schema.prisma')
    const schemaContent = fs.readFileSync(schemaPath, 'utf-8')

    const tenantClientPath = path.resolve(__dirname, '../src/tenant-client.ts')
    const tenantClientContent = fs.readFileSync(tenantClientPath, 'utf-8')

    // Parse models from schema.prisma
    const modelBlocks = schemaContent.match(/model\s+(\w+)\s+\{[\s\S]*?^\}/gm) || []
    const schemaOrgModels: string[] = []

    for (const block of modelBlocks) {
      const nameMatch = block.match(/model\s+(\w+)/)
      if (!nameMatch) continue
      const modelName = nameMatch[1]

      const lines = block.split('\n').map((l) => l.trim())
      const hasOrgIdField = lines.some((l) => /^organizationId\s+String/.test(l))

      if (hasOrgIdField) {
        schemaOrgModels.push(modelName)
      }
    }

    // Extract TENANT_MODELS Set from tenant-client.ts (stripping inline comments first)
    const tmMatch = tenantClientContent.match(/const TENANT_MODELS = new Set\(\[([\s\S]*?)\]\)/)
    expect(tmMatch).toBeTruthy()
    const registeredTenantModels = new Set(
      tmMatch![1]
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/.*$/gm, '')
        .split(',')
        .map((x) => x.trim().replace(/['"]/g, '').toLowerCase())
        .filter((x) => x.length > 0)
    )

    const unhandledModels: string[] = []

    for (const model of schemaOrgModels) {
      const modelLower = model.charAt(0).toLowerCase() + model.slice(1)
      const isRegistered = registeredTenantModels.has(modelLower.toLowerCase())
      const isExempt = model in EXEMPT_MODELS && EXEMPT_MODELS[model].length > 10

      if (!isRegistered && !isExempt) {
        unhandledModels.push(model)
      }
    }

    if (unhandledModels.length > 0) {
      throw new Error(
        `[CI INVARIANT VIOLATION] The following Prisma models have an 'organizationId' field but are MISSING from TENANT_MODELS in packages/db/src/tenant-client.ts and are NOT in the reviewed exemption list:\n` +
          unhandledModels.map((m) => ` - ${m}`).join('\n') +
          `\n\nRemediation:\n1. If this is a tenant-scoped business model, add '${unhandledModels[0].charAt(0).toLowerCase() + unhandledModels[0].slice(1)}' to TENANT_MODELS in packages/db/src/tenant-client.ts.\n2. If this is a platform-level model, add it to EXEMPT_MODELS in packages/db/tests/tenant-models-invariant.test.ts with written rationale.`
      )
    }

    expect(unhandledModels).toEqual([])
    expect(schemaOrgModels.length).toBeGreaterThanOrEqual(119)
  })

  it('enforces that all models in SOFT_DELETE_MODELS possess deletedAt in schema.prisma', () => {
    const schemaPath = path.resolve(__dirname, '../prisma/schema.prisma')
    const schemaContent = fs.readFileSync(schemaPath, 'utf-8')

    const tenantClientPath = path.resolve(__dirname, '../src/tenant-client.ts')
    const tenantClientContent = fs.readFileSync(tenantClientPath, 'utf-8')

    const modelBlocks = schemaContent.match(/model\s+(\w+)\s+\{[\s\S]*?^\}/gm) || []
    const schemaSoftDeleteModels = new Set<string>()

    for (const block of modelBlocks) {
      const nameMatch = block.match(/model\s+(\w+)/)
      if (!nameMatch) continue
      const modelName = nameMatch[1]
      const lines = block.split('\n').map((l) => l.trim())
      const hasDeletedAt = lines.some((l) => /^deletedAt\s+DateTime\?/.test(l))

      if (hasDeletedAt) {
        schemaSoftDeleteModels.add(modelName.toLowerCase())
      }
    }

    const sdMatch = tenantClientContent.match(/const SOFT_DELETE_MODELS = new Set\(\[([\s\S]*?)\]\)/)
    expect(sdMatch).toBeTruthy()
    const registeredSdModels = sdMatch![1]
      .split(',')
      .map((x) => x.trim().replace(/['"]/g, '').toLowerCase())
      .filter((x) => x.length > 0)

    const invalidSdModels: string[] = []
    for (const model of registeredSdModels) {
      if (!schemaSoftDeleteModels.has(model.toLowerCase())) {
        invalidSdModels.push(model)
      }
    }

    expect(invalidSdModels).toEqual([])
  })
})
