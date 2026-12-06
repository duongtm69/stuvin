import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const WEB_ROOT = path.resolve(__dirname, '../')

interface Violation {
  file: string
  line: number
  rule: string
  snippet: string
}

const PILOT_FIXTURE_PATTERNS = [
  /owner@pilotstudio\.vn/i,
  /pilot-studio\.stuvin\.com/i,
  /Pilot Pilates Studio/i,
  /Pilot Studio Free/i,
]

const FORBIDDEN_FALLBACK_PATTERNS = [
  /\?\?\s*['"]Asia\/Ho_Chi_Minh['"]/i,
  /default\(['"]Asia\/Ho_Chi_Minh['"]\)/i,
  /\?\?\s*['"]VND['"]/i,
  /default\(['"]VND['"]\)/i,
]

const RAW_HEX_COLOR_PATTERN = /#[0-9A-Fa-f]{3,8}\b/g

// Files approved to define raw palette colors or design tokens
const APPROVED_HEX_FILES = [
  'globals.css',
  'tokens.css',
  'tailwind.config',
  'audit-guardrails.ts',
  'presentation.ts',
]

function scanDirectory(dir: string, fileList: string[] = []): string[] {
  const files = fs.readdirSync(dir)
  for (const file of files) {
    const filePath = path.join(dir, file)
    const stat = fs.statSync(filePath)
    if (stat.isDirectory()) {
      if (!file.startsWith('.') && file !== 'node_modules' && file !== '.next') {
        scanDirectory(filePath, fileList)
      }
    } else if (file.endsWith('.ts') || file.endsWith('.tsx')) {
      fileList.push(filePath)
    }
  }
  return fileList
}

function runAudit() {
  console.log('🔍 Running STUVIN Hardcode Guardrails Audit...')
  const files = scanDirectory(path.join(WEB_ROOT, 'app'))
    .concat(scanDirectory(path.join(WEB_ROOT, 'components')))

  const violations: Violation[] = []

  for (const file of files) {
    const relativePath = path.relative(WEB_ROOT, file)
    const content = fs.readFileSync(file, 'utf8')
    const lines = content.split('\n')

    lines.forEach((line, idx) => {
      const lineNum = idx + 1

      // 1. Pilot Fixtures
      for (const pattern of PILOT_FIXTURE_PATTERNS) {
        if (pattern.test(line)) {
          violations.push({
            file: relativePath,
            line: lineNum,
            rule: 'NO_PILOT_FIXTURE',
            snippet: line.trim(),
          })
        }
      }

      // 2. Forbidden Operational Fallbacks
      for (const pattern of FORBIDDEN_FALLBACK_PATTERNS) {
        if (pattern.test(line)) {
          violations.push({
            file: relativePath,
            line: lineNum,
            rule: 'NO_UNSAFE_FALLBACK',
            snippet: line.trim(),
          })
        }
      }

      // 3. Raw Hex Colors in non-approved files
      const isApprovedHexFile = APPROVED_HEX_FILES.some((approved) => relativePath.includes(approved))
      if (!isApprovedHexFile) {
        const hexMatches = line.match(RAW_HEX_COLOR_PATTERN)
        if (hexMatches) {
          violations.push({
            file: relativePath,
            line: lineNum,
            rule: 'NO_RAW_HEX_COLOR',
            snippet: line.trim(),
          })
        }
      }
    })
  }

  console.log(`\n📋 Guardrail Audit Summary:`)
  console.log(`- Total Files Scanned: ${files.length}`)
  console.log(`- Total Violations Detected: ${violations.length}`)

  const byRule = violations.reduce((acc, v) => {
    acc[v.rule] = (acc[v.rule] || 0) + 1
    return acc
  }, {} as Record<string, number>)

  console.log('\nBreakdown by Rule:')
  Object.entries(byRule).forEach(([rule, count]) => {
    console.log(`  - ${rule}: ${count}`)
  })

  // Save baseline report
  const reportPath = path.join(WEB_ROOT, 'guardrails-report.json')
  fs.writeFileSync(reportPath, JSON.stringify({ timestamp: new Date().toISOString(), totalViolations: violations.length, violations }, null, 2))
  console.log(`\n✅ Guardrails report written to ${reportPath}`)
}

runAudit()
