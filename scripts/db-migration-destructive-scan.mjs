import { readFileSync } from 'node:fs'

const [file, ...extra] = process.argv.slice(2)
if (!file || extra.length) throw new Error('Pass one migration SQL file')
// Conservative static scan, including whitespace and SQL comments between DDL keywords.
// Keep literals/comments in the input: false positives require review, rather than hiding real SQL.
// Dynamic SQL and semantic data loss still require human migration review.
const gap = String.raw`(?:\s|/\*[\s\S]*?\*/|--[^\r\n]*(?:\r?\n|$))+`
const destructive = new RegExp(String.raw`\bDROP${gap}(?:TABLE|COLUMN|DATABASE|SCHEMA)\b|\bTRUNCATE\b`, 'i')
process.stdout.write(destructive.test(readFileSync(file, 'utf8')) ? 'DESTRUCTIVE\n' : 'CLEAR\n')
