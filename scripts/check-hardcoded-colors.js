#!/usr/bin/env node

/**
 * scripts/check-hardcoded-colors.js
 * 
 * Quality Guard & Color Classification for STUVIN Design System v3.0
 * Classifies hardcoded colors into:
 *   Category A: Semantic presentation colors (Target for remediation -> Must be 0 in Primitives)
 *   Category B: Chart/data visualization palette
 *   Category C: Organization branding
 *   Category D: Media/external metadata
 *   Category E: Third-party/approved exceptions (Stripe, VNPay, VietQR, SePay)
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ROOT_DIRS = [
  path.join(__dirname, '../apps/web/app'),
  path.join(__dirname, '../apps/web/components'),
];

const EXEMPT_PATTERNS = [
  /globals\.css/,
  /\.spec\.ts/,
  /\.test\.ts/,
];

const THIRD_PARTY_KEYWORDS = ['stripe', 'vnpay', 'vietqr', 'sepay', 'momo', 'zalopay', 'google', 'apple'];
const CHART_KEYWORDS = ['recharts', 'chart', 'pie', 'bar', 'tooltip', 'responsivecontainer', 'chart-palette', 'linechart', 'piechart'];

const HEX_REGEX = /#([0-9a-fA-F]{3,8})\b/g;

let totalFilesChecked = 0;
const counts = {
  categoryA: 0, // Semantic presentation
  categoryB: 0, // Charts & visualizers
  categoryC: 0, // Branding
  categoryD: 0, // Media/metadata
  categoryE: 0, // Third party
};

const primitiveViolations = [];
const fileBreakdown = {};

function classifyOccurrence(filePath, line, _hex) {
  const lowerLine = line.toLowerCase();
  const lowerPath = filePath.toLowerCase();

  // Category E: Third-party providers
  for (const kw of THIRD_PARTY_KEYWORDS) {
    if (lowerLine.includes(kw) || lowerPath.includes(kw)) {
      return 'categoryE';
    }
  }

  // Category B: Data visualizers & Charts
  for (const kw of CHART_KEYWORDS) {
    if (lowerLine.includes(kw) || lowerPath.includes(kw)) {
      return 'categoryB';
    }
  }

  // Category C: Branding
  if (lowerLine.includes('logo') || lowerLine.includes('brand') || lowerPath.includes('brand')) {
    return 'categoryC';
  }

  // Category D: Media/external metadata
  if (lowerLine.includes('avatar') || lowerLine.includes('icon') || lowerLine.includes('thumbnail')) {
    return 'categoryD';
  }

  // Category A: Semantic presentation
  return 'categoryA';
}

function scanFile(filePath) {
  for (const exp of EXEMPT_PATTERNS) {
    if (exp.test(filePath)) return;
  }

  const content = fs.readFileSync(filePath, 'utf8');
  const lines = content.split('\n');
  const isPrimitive = filePath.includes('/components/ui/');

  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')) return;

    const matches = line.match(HEX_REGEX);
    if (matches) {
      matches.forEach((hex) => {
        const cat = classifyOccurrence(filePath, line, hex);
        counts[cat]++;

        const relPath = path.relative(path.join(__dirname, '..'), filePath);
        if (!fileBreakdown[relPath]) {
          fileBreakdown[relPath] = { categoryA: 0, other: 0 };
        }

        if (cat === 'categoryA') {
          fileBreakdown[relPath].categoryA++;
          if (isPrimitive) {
            primitiveViolations.push({
              file: relPath,
              line: idx + 1,
              content: trimmed,
              hex,
            });
          }
        } else {
          fileBreakdown[relPath].other++;
        }
      });
    }
  });

  totalFilesChecked++;
}

function walkDir(dir) {
  if (!fs.existsSync(dir)) return;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules' && entry.name !== '.next') {
        walkDir(fullPath);
      }
    } else if (entry.isFile() && (entry.name.endsWith('.tsx') || entry.name.endsWith('.ts'))) {
      scanFile(fullPath);
    }
  }
}

console.log('🔍 Executing STUVIN Color Classification & Quality Guard...');
ROOT_DIRS.forEach(walkDir);

console.log(`\nChecked ${totalFilesChecked} files.`);
console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
console.log('📊 HARDCODED COLOR CLASSIFICATION BREAKDOWN:');
console.log(`  • Category A (Semantic Presentation):  ${counts.categoryA}`);
console.log(`  • Category B (Charts & Visualizers):   ${counts.categoryB}`);
console.log(`  • Category C (Branding & Logos):       ${counts.categoryC}`);
console.log(`  • Category D (Media & Metadata):       ${counts.categoryD}`);
console.log(`  • Category E (Third-Party Integrations):${counts.categoryE}`);
console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

console.log(`\n🛡️ SHARED PRIMITIVES (apps/web/components/ui/):`);
if (primitiveViolations.length > 0) {
  console.error(`❌ FAILED: Found ${primitiveViolations.length} Category A violations in canonical UI primitives:`);
  primitiveViolations.forEach((v) => {
    console.error(`  - ${v.file}:${v.line} (${v.hex}) -> "${v.content.slice(0, 60)}..."`);
  });
  process.exit(1);
} else {
  console.log(`✅ PASSED: Exactly 0 Category A hardcoded colors in canonical shared primitives!`);
}
