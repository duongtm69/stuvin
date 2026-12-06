import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const mobileRequire = createRequire(join(root, 'apps/mobile/package.json'))
const expoRequire = createRequire(mobileRequire.resolve('expo/package.json'))
const cliRequire = createRequire(expoRequire.resolve('@expo/cli/package.json'))
const tar = cliRequire('tar')
const { extractLocalNpmTarballAsync } = cliRequire('./build/src/utils/npm.js')
const { extractAsync } = cliRequire('./build/src/utils/tar.js')

test('Expo npm-template extraction works with the patched tar package', async () => {
  assert.equal(cliRequire('tar/package.json').version, '7.5.22')
  const dir = mkdtempSync(join(tmpdir(), 'stuvin-expo-template-'))
  try {
    const input = join(dir, 'input'), output = join(dir, 'output'), archive = join(dir, 'template.tgz')
    mkdirSync(join(input, 'package'), { recursive: true })
    writeFileSync(join(input, 'package/package.json'), JSON.stringify({ name: 'stuvin-tar-fixture', private: true }))
    writeFileSync(join(input, 'package/index.js'), 'export const name = "STUVIN"\n')
    await tar.create({ gzip: true, file: archive, cwd: input }, ['package'])
    const checksum = await extractLocalNpmTarballAsync(archive, { cwd: output, name: 'STUVINFixture', strip: 1 })
    assert.equal(readFileSync(join(output, 'index.js'), 'utf8'), 'export const name = "STUVIN"\n')
    assert.equal(JSON.parse(readFileSync(join(output, 'package.json'), 'utf8')).private, true)
    assert.equal(checksum, createHash('md5').update(readFileSync(archive)).digest('hex'))
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('Expo falls back to real JavaScript tar extraction when native tar is unavailable', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'stuvin-expo-fallback-'))
  const previousPath = process.env.PATH
  try {
    const input = join(dir, 'input'), output = join(dir, 'output'), archive = join(dir, 'native-fallback.tgz')
    mkdirSync(input); mkdirSync(output)
    writeFileSync(join(input, 'lesson.txt'), 'STUVIN archive round trip')
    await tar.create({ gzip: true, file: archive, cwd: input }, ['lesson.txt'])
    process.env.PATH = ''
    await extractAsync(archive, output)
    assert.equal(readFileSync(join(output, 'lesson.txt'), 'utf8'), 'STUVIN archive round trip')
  } finally {
    if (previousPath === undefined) delete process.env.PATH
    else process.env.PATH = previousPath
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the Expo content cache keeps working after its unused tar dependency is upgraded', async () => {
  const cacheRequire = createRequire(cliRequire.resolve('cacache/package.json'))
  assert.equal(cacheRequire('tar/package.json').version, '7.5.22')
  const cache = cliRequire('cacache')
  const dir = mkdtempSync(join(tmpdir(), 'stuvin-expo-cache-'))
  try {
    const data = 'STUVIN verified cache bytes'
    const integrity = await cache.put(dir, 'stuvin-security-check', data)
    const entry = await cache.get(dir, 'stuvin-security-check')
    assert.equal(entry.data.toString('utf8'), data)
    assert.equal(String(entry.integrity), String(integrity))
    const verified = await cache.verify(dir)
    assert.equal(verified.badContentCount, 0)
    await cache.rm.entry(dir, 'stuvin-security-check')
    assert.equal(await cache.get.info(dir, 'stuvin-security-check'), null)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
