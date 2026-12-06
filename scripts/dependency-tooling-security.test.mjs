import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { mkdtemp, mkdir, writeFile, readFile, symlink, lstat, readlink, rm } from 'node:fs/promises'
import { existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const rootRequire = createRequire(join(root, 'package.json'))
const eslint = createRequire(rootRequire.resolve('eslint/package.json'))
const fileCache = createRequire(eslint.resolve('file-entry-cache/package.json'))
const flatCache = createRequire(fileCache.resolve('flat-cache/package.json'))
const config = createRequire(join(root, 'packages/eslint-config/package.json'))
const boundaries = createRequire(config.resolve('eslint-plugin-boundaries/package.json'))
const admin = createRequire(join(root, 'apps/admin/package.json'))
const tailwind = createRequire(admin.resolve('@tailwindcss/postcss'))
const tailwindNode = createRequire(tailwind.resolve('@tailwindcss/node'))
const flatted = flatCache('flatted')
// ESLint loads this dependency through its import-only export condition.
const humanfsRoot = join(dirname(dirname(eslint.resolve('eslint/package.json'))), '@humanfs/node')
const humanfsManifest = JSON.parse(readFileSync(join(humanfsRoot, 'package.json'), 'utf8'))
function installedVersion(consumer, name) {
  for (let path = dirname(consumer.resolve(name)); path !== dirname(path); path = dirname(path)) {
    const manifest = join(path, 'package.json')
    if (!existsSync(manifest)) continue
    const value = JSON.parse(readFileSync(manifest, 'utf8'))
    if (value.name === name) return value.version
  }
  throw new Error(`Package manifest not found: ${name}`)
}

test('ESLint and Tailwind resolve the released patch versions through their actual dependency paths', () => {
  for (const [consumer, name, version] of [[eslint, 'ajv', '6.14.0'], [flatCache, 'flatted', '3.4.2'], [boundaries, 'micromatch', '4.0.8'], [tailwindNode, 'source-map-js', '1.2.2']]) {
    assert.equal(installedVersion(consumer, name), version)
  }
  assert.equal(humanfsManifest.name, '@humanfs/node')
  assert.equal(humanfsManifest.version, '0.16.8')
})

test('ESLint cache serialization preserves cyclic records and does not expose Array.prototype for forged indices', () => {
  const value = { name: 'STUVIN cache entry', nested: { enabled: true } }; value.self = value
  const restored = flatted.parse(flatted.stringify(value))
  assert.equal(restored.self, restored)
  assert.deepEqual(restored.nested, value.nested)
  const parsed = flatted.parse('[{"x":"__proto__"}]')
  assert.notEqual(parsed.x, Array.prototype)
  assert.notEqual(parsed.x, Object.prototype)
})

test('ESLint cache parser handles a deep reference chain without recursive stack overflow', () => {
  const depth = 20000
  const data = Array.from({ length: depth }, (_, index) => ({ a: String(index + 1) }))
  data.push({ a: 'leaf' })
  assert.doesNotThrow(() => flatted.parse(JSON.stringify(data)))
})

test('ESLint JSON schema validator preserves ordinary validation and rejects invalid dynamic patterns', () => {
  const Ajv = eslint('ajv'), ajv = new Ajv({ $data: true })
  const validate = ajv.compile({ type: 'object', properties: { pattern: { type: 'string' }, value: { type: 'string', pattern: { $data: '1/pattern' } } }, required: ['pattern', 'value'] })
  assert.equal(validate({ pattern: '^STUVIN$', value: 'STUVIN' }), true)
  assert.equal(validate({ pattern: '^STUVIN$', value: 'other' }), false)
  assert.equal(validate({ pattern: '[', value: 'other' }), false)
})

test('ESLint filesystem copying preserves a symlink instead of dereferencing a file outside the source tree', async () => {
  const { NodeHfs } = await import(pathToFileURL(join(humanfsRoot, humanfsManifest.exports.import.default)).href)
  const hfs = new NodeHfs()
  const directory = await mkdtemp(join(tmpdir(), 'stuvin-humanfs-'))
  try {
    const source = join(directory, 'src'), target = join(directory, 'dst'), outside = join(directory, 'outside.txt')
    await mkdir(source); await writeFile(outside, 'STUVIN isolated fixture')
    await writeFile(join(source, 'ordinary.txt'), 'STUVIN copied text')
    await symlink(outside, join(source, 'link.txt'))
    await hfs.copyAll(source, target)
    assert.equal(await readFile(join(target, 'ordinary.txt'), 'utf8'), 'STUVIN copied text')
    assert.equal((await lstat(join(target, 'link.txt'))).isSymbolicLink(), true)
    assert.equal(await readlink(join(target, 'link.txt')), outside)
  } finally { await rm(directory, { recursive: true, force: true }) }
})

test('Tailwind source maps preserve real mappings and reject unbounded indexed offsets before iteration', () => {
  const { SourceMapConsumer, SourceMapGenerator } = tailwindNode('source-map-js')
  const generator = new SourceMapGenerator({ file: 'output.css' })
  generator.addMapping({ source: 'input.css', original: { line: 1, column: 0 }, generated: { line: 1, column: 0 } })
  const sourceMap = generator.toJSON(), consumer = new SourceMapConsumer(sourceMap)
  assert.deepEqual(consumer.originalPositionFor({ line: 1, column: 0 }), { source: 'input.css', line: 1, column: 0, name: null })
  for (const line of [1000000000, Infinity, -1, 1.5]) {
    assert.throws(() => new SourceMapConsumer({ version: 3, sections: [{ offset: { line, column: 0 }, map: sourceMap }] }), /offset/i)
  }
})
