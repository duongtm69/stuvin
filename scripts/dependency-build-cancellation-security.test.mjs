import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdtempSync, mkdirSync, writeFileSync, readdir, readdirSync, rmSync } from 'node:fs'
import * as fs from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { setImmediate } from 'node:timers'

const mobile = createRequire(new URL('../apps/mobile/package.json', import.meta.url))
const expo = createRequire(mobile.resolve('expo/package.json'))
const cli = createRequire(expo.resolve('@expo/cli/package.json'))
const globRequire = createRequire(cli.resolve('glob/package.json'))
const { Minimatch } = globRequire('minimatch')
const { glob, globStream, globSync } = cli('glob')
const admin = createRequire(new URL('../apps/admin/package.json', import.meta.url))
const render = createRequire(createRequire(admin.resolve('resend')).resolve('@react-email/render'))
const html = createRequire(render.resolve('html-to-text'))
const merge = html('deepmerge')

test('Expo minimatch bounds short **/.. pattern amplification at the configured preprocessing cap', () => {
  const matcher = new Minimatch('**/../a/b/'.repeat(6) + 'end', { optimizationLevel: 2, braceExpandMax: 16 })
  assert.ok(matcher.globParts.length <= 16, `Generated ${matcher.globParts.length} patterns from a bounded input`)
  assert.equal(new Minimatch('studio/{private,group}/**/*.ts', { optimizationLevel: 2 }).match('studio/private/lesson.ts'), true)
  assert.equal(new Minimatch('studio/{private,group}/**/*.ts', { optimizationLevel: 2 }).match('studio/other/lesson.ts'), false)
})

test('Expo minimatch does not compare every pair in a large set of equivalent-to-compile patterns', () => {
  const original = Minimatch.prototype.partsMatch
  let comparisons = 0
  Minimatch.prototype.partsMatch = function (...args) { comparisons++; return original.apply(this, args) }
  try {
    const matcher = new Minimatch('{' + Array.from({ length: 1001 }, (_, i) => `service${i}`).join(',') + '}', { optimizationLevel: 2 })
    assert.equal(matcher.match('service1000'), true)
    assert.equal(matcher.match('other'), false)
    assert.equal(comparisons, 0)
  } finally { Minimatch.prototype.partsMatch = original }
})

test('ESLint minimatch3 preserves its legacy callable API and has no affected optimization pass', () => {
  const eslint = createRequire(createRequire(new URL('../package.json', import.meta.url)).resolve('eslint/package.json'))
  const legacy = eslint('minimatch')
  assert.equal(typeof legacy, 'function')
  assert.equal(legacy.Minimatch.prototype.firstPhasePreProcess, undefined)
  assert.equal(legacy('studio/private/lesson.ts', 'studio/{private,group}/**/*.ts'), true)
  assert.equal(legacy('studio/other/lesson.ts', 'studio/{private,group}/**/*.ts'), false)
})

for (const mode of ['promise', 'stream']) test(`The installed Expo glob ${mode} stops traversal after its first real readdir is cancelled`, async () => {
  const root = mkdtempSync(join(tmpdir(), 'stuvin-glob-abort-'))
  const controller = new globalThis.AbortController(), reason = new Error('STUVIN explicit bounded cancellation fixture')
  let readsAfterAbort = 0, active = 0, resolveDrain
  const drained = new Promise(resolve => { resolveDrain = resolve })
  try {
    for (const parent of ['a', 'b', 'c']) for (const child of ['one', 'two', 'three']) {
      const directory = join(root, parent, child); mkdirSync(directory, { recursive: true }); writeFileSync(join(directory, 'lesson.txt'), 'STUVIN bounded fixture')
    }
    const adapter = { ...fs, readdir(path, options, callback) {
      assert.ok(String(path).startsWith(root))
      if (controller.signal.aborted) readsAfterAbort++
      active++
      readdir(path, options, (error, entries) => {
        if (!controller.signal.aborted) controller.abort(reason)
        try { callback(error, entries) } finally {
          active--; setImmediate(() => { if (active === 0) resolveDrain() })
        }
      })
    } }
    const options = { cwd: root, signal: controller.signal, fs: adapter }
    const operation = mode === 'promise' ? glob('**/*', options) : new Promise((resolve, reject) => {
      const stream = globStream('**/*', options); stream.on('error', reject); stream.on('end', resolve); stream.resume()
    })
    await assert.rejects(operation, error => error === reason)
    await drained
    assert.equal(readsAfterAbort, 0)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('The installed Expo synchronous glob also stops reads when cancellation happens inside readdirSync', () => {
  const root = mkdtempSync(join(tmpdir(), 'stuvin-glob-sync-abort-')), controller = new globalThis.AbortController()
  let readsAfterAbort = 0
  try {
    for (const child of ['one', 'two', 'three']) { mkdirSync(join(root, child)); writeFileSync(join(root, child, 'lesson.txt'), 'STUVIN bounded fixture') }
    const adapter = { ...fs, readdirSync(path, options) {
      assert.ok(String(path).startsWith(root)); if (controller.signal.aborted) readsAfterAbort++
      const entries = readdirSync(path, options); controller.abort(); return entries
    } }
    assert.throws(() => globSync('**/*', { cwd: root, signal: controller.signal, fs: adapter }), error => error === controller.signal.reason)
    assert.equal(readsAfterAbort, 0)
  } finally { rmSync(root, { recursive: true, force: true }) }
})

test('The Expo minimatch ESM entry uses the same bounded preprocessing and valid matching', async () => {
  const module = await import(pathToFileURL(join(dirname(globRequire.resolve('minimatch/package.json')), 'dist/esm/index.js')))
  const matcher = new module.Minimatch('**/../a/b/'.repeat(6) + 'end', { optimizationLevel: 2, braceExpandMax: 16 })
  assert.ok(matcher.globParts.length <= 16)
  assert.equal(module.minimatch('studio/private/lesson.ts', 'studio/{private,group}/**/*.ts'), true)
})

test('The real email renderer merge keeps __proto__ data from changing the returned object prototype', () => {
  const result = merge(Object.create(null), JSON.parse('{"__proto__":{"isAdmin":true},"label":"STUVIN"}'))
  assert.equal(Object.getPrototypeOf(result), Object.prototype)
  assert.equal(result.isAdmin, undefined)
  assert.equal(result.label, 'STUVIN')
  assert.equal({}.isAdmin, undefined)
  const own = Object.create(null); Object.defineProperty(own, '__proto__', { enumerable: true, value: { isAdmin: true } })
  assert.equal(Object.getPrototypeOf(merge(own, {})), Object.prototype)
})

test('Email renderer merge retains nested options, arrays, symbols and custom merge behavior', () => {
  const symbol = Symbol('STUVIN option'), first = { nested: { first: true }, rows: ['a'], [symbol]: 'STUVIN' }
  const result = merge(first, { nested: { second: true }, rows: ['b'] })
  assert.deepEqual(result.nested, { first: true, second: true }); assert.deepEqual(result.rows, ['a', 'b'])
  assert.equal(result[symbol], 'STUVIN'); assert.deepEqual(first.rows, ['a'])
  assert.deepEqual(merge({ rows: ['a'] }, { rows: ['b'] }, { customMerge: key => key === 'rows' ? (_target, source) => source : undefined }).rows, ['b'])
  assert.ok(html('html-to-text').convert('<p>STUVIN receipt</p>').includes('STUVIN receipt'))
})
