import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, realpathSync, rmSync, createWriteStream } from 'node:fs'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { gunzipSync } from 'node:zlib'
import { Buffer } from 'node:buffer'
import { URLSearchParams } from 'node:url'
import { Worker } from 'node:worker_threads'
import { setTimeout, clearTimeout } from 'node:timers'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const mobile = createRequire(join(root, 'apps/mobile/package.json'))
const expo = createRequire(mobile.resolve('expo/package.json'))
const cli = createRequire(expo.resolve('@expo/cli/package.json'))
const rn = createRequire(mobile.resolve('react-native/package.json'))
const rnCli = createRequire(rn.resolve('@react-native/community-cli-plugin/package.json'))
const metro = createRequire(rnCli.resolve('metro/package.json'))
const config = createRequire(rnCli.resolve('metro-config/package.json'))
const pretty = createRequire(cli.resolve('@expo/xcpretty/package.json'))
const cosmic = createRequire(config.resolve('cosmiconfig/package.json'))
const web = createRequire(join(root, 'apps/web/package.json'))
const admin = createRequire(join(root, 'apps/admin/package.json'))
const plugins = createRequire(expo.resolve('@expo/config-plugins/package.json'))
const xcode = createRequire(plugins.resolve('xcode/package.json'))
const simplePlist = createRequire(xcode.resolve('simple-plist/package.json'))
const plist = createRequire(simplePlist.resolve('plist/package.json'))
const expoPlist = createRequire(cli.resolve('@expo/plist/package.json'))

for (const [name, consumer] of [['Expo xcpretty', pretty], ['Metro cosmiconfig', cosmic]]) {
  test(`${name}: YAML config still parses and empty merge sources consume the security budget`, () => {
    const yaml = consumer('js-yaml')
    const source = 'defaults: &defaults\n  capacity: 4\nclass:\n  <<: *defaults\n  name: Private Class\n'
    assert.deepEqual(yaml.load(source).class, { capacity: 4, name: 'Private Class' })
    assert.throws(() => yaml.load('arr: &a [{}, {}, {}]\ntarget:\n  <<: *a\n', {
      maxTotalMergeKeys: 2,
    }), /maxTotalMergeKeys/)
  })
}

test('Metro cosmiconfig loads real YAML files with the maintained safe parser', async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'stuvin-metro-config-')))
  try {
    const file = join(dir, 'metro.config.yaml')
    writeFileSync(file, 'name: STUVIN\ntransformer:\n  enabled: true\n  platforms: [ios, android]\nclass:\n  capacity: 4\n  title: "Private Class & Lớp riêng"\n')
    const explorer = config('cosmiconfig')('metro')
    const result = await explorer.load(file)
    assert.equal(result.filepath, file)
    assert.deepEqual(result.config, {
      name: 'STUVIN', transformer: { enabled: true, platforms: ['ios', 'android'] },
      class: { capacity: 4, title: 'Private Class & Lớp riêng' },
    })
    explorer.clearCaches()
    writeFileSync(file, 'code: !!js/function function () { return 1 }')
    await assert.rejects(explorer.load(file), /unknown tag/)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('React Native coverage config loads YAML extensions and rejects executable tags', async () => {
  const babelJest = createRequire(rn.resolve('babel-jest/package.json'))
  const coverage = createRequire(babelJest.resolve('babel-plugin-istanbul/package.json'))
  const { loadNycConfig } = coverage('@istanbuljs/load-nyc-config')
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'stuvin-nyc-config-')))
  try {
    writeFileSync(join(dir, 'package.json'), '{"private":true}')
    writeFileSync(join(dir, 'base.yaml'), 'all: true\ninclude: [src/**]\n')
    const file = join(dir, '.nycrc.yaml')
    writeFileSync(file, 'extends: ./base.yaml\nexclude: [dist/**]\n')
    const result = await loadNycConfig({ cwd: dir, nycrcPath: '.nycrc.yaml' })
    assert.equal(result.all, true)
    assert.deepEqual(result.include, ['src/**'])
    assert.deepEqual(result.exclude, ['dist/**'])
    writeFileSync(file, 'code: !!js/function function () { return 1 }')
    await assert.rejects(loadNycConfig({ cwd: dir, nycrcPath: '.nycrc.yaml' }), /unknown tag/)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('Expo Bunyan writes valid unique UUIDs in actual log records', async () => {
  const rudder = createRequire(cli.resolve('@expo/rudder-sdk-node/package.json'))
  const bunyanRequire = createRequire(rudder.resolve('@expo/bunyan/package.json'))
  const dir = mkdtempSync(join(tmpdir(), 'stuvin-bunyan-records-'))
  const file = join(dir, 'records.jsonl')
  const stream = createWriteStream(file)
  try {
    const logger = rudder('@expo/bunyan').createLogger({ name: 'STUVIN', stream })
    logger.info({ capacity: 4 }, 'STUVIN Private Class')
    logger.info({ capacity: 2 }, 'STUVIN Private Class')
    stream.end(); await once(stream, 'close')
    const records = readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line))
    assert.equal(records.length, 2)
    const uuid = bunyanRequire('uuid')
    assert.ok(records.every(record => uuid.validate(record.id) && uuid.version(record.id) === 1))
    assert.notEqual(records[0].id, records[1].id)
    assert.equal(records[0].capacity, 4)
    assert.throws(() => uuid.v5('STUVIN', uuid.v5.DNS, new Uint8Array(8), 4), RangeError)
  } finally {
    stream.destroy()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Xcode still generates and serializes valid project IDs', () => {
  const dir = mkdtempSync(join(tmpdir(), 'stuvin-xcode-project-'))
  try {
    const file = join(dir, 'project.pbxproj')
    writeFileSync(file, '// !$*UTF8*$!\n{ archiveVersion = 1; classes = {}; objectVersion = 56; objects = {}; rootObject = 000000000000000000000001; }\n')
    const api = plugins('xcode')
    const project = api.project(file)
    project.parseSync()
    const id = project.generateUuid()
    assert.match(id, /^[A-F0-9]{24}$/)
    project.hash.project.objects.PBXGroup = { [id]: { isa: 'PBXGroup', name: 'STUVIN', children: [] } }
    writeFileSync(file, project.writeSync())
    const parsed = api.project(file)
    parsed.parseSync()
    assert.equal(parsed.hash.project.objects.PBXGroup[id].name, 'STUVIN')
    for (const consumer of [xcode, createRequire(cli.resolve('@expo/rudder-sdk-node/package.json'))]) {
      const uuid = consumer('uuid')
      assert.throws(() => uuid.v5('STUVIN', uuid.v5.DNS, new Uint8Array(8), 4), RangeError)
    }
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('Expo analytics SDK generates message IDs over actual loopback HTTP', { timeout: 10_000 }, async () => {
  let received
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    received = JSON.parse(Buffer.concat(chunks).toString())
    res.setHeader('Content-Type', 'application/json')
    res.end('{"success":true}')
  })
  try {
    server.listen(0, '127.0.0.1'); await once(server, 'listening')
    const Analytics = cli('@expo/rudder-sdk-node').default
    const analytics = new Analytics('protocol-fixture', `http://127.0.0.1:${server.address().port}`, {
      flushAt: 1, flushInterval: 0, timeout: 2_000,
    })
    await new Promise((resolve, reject) => analytics.track({
      userId: 'stuvin-protocol-fixture', event: 'STUVIN dependency verification',
    }, error => error ? reject(error) : resolve()))
    assert.equal(received.batch.length, 1)
    assert.match(received.batch[0].messageId, /^node-[a-f0-9]{32}-[a-f0-9-]{36}$/)
  } finally {
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
  }
})

test('Expo and Vite glob consumers discover the same real files after matcher updates', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'stuvin-glob-consumer-'))
  try {
    mkdirSync(join(dir, 'src')); mkdirSync(join(dir, 'dist'))
    for (const path of ['src/class.ts', 'src/portal.tsx', 'src/readme.md', 'dist/ignored.ts']) {
      writeFileSync(join(dir, path), 'STUVIN')
    }
    const options = { cwd: dir, ignore: ['dist/**'] }
    const expected = ['src/class.ts', 'src/portal.tsx']
    assert.deepEqual((await cli('glob').glob('**/*.{ts,tsx}', options)).sort(), expected)
    assert.deepEqual((await cli('fast-glob')('**/*.{ts,tsx}', options)).sort(), expected)
    const vite = createRequire(web.resolve('vite/package.json'))
    assert.deepEqual((await vite('tinyglobby').glob('**/*.{ts,tsx}', options)).sort(), expected)
    assert.equal(cli('minimatch')('src/class.ts', '**/*.{ts,tsx}'), true)
    assert.equal(cli('minimatch')('src/readme.md', '**/*.{ts,tsx}'), false)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('Expo compression and Undici exchange actual gzip and survive an aborted response', { timeout: 10_000 }, async () => {
  const { request, Agent } = cli('undici')
  const agent = new Agent()
  const middleware = cli('compression')({ threshold: 0 })
  const text = 'STUVIN Private Class & Portal\n'.repeat(100)
  let abortedResponseClosed
  const abortedClosed = new Promise(resolve => { abortedResponseClosed = resolve })
  const server = createServer((req, res) => {
    middleware(req, res, () => {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8')
      if (req.url === '/abort') {
        res.once('close', abortedResponseClosed)
        res.write(text); res.flush()
      } else res.end(text)
    })
  })
  try {
    server.listen(0, '127.0.0.1'); await once(server, 'listening')
    const url = `http://127.0.0.1:${server.address().port}`
    const response = await request(url, { dispatcher: agent, headers: { 'accept-encoding': 'gzip' } })
    assert.equal(response.statusCode, 200)
    assert.equal(response.headers['content-encoding'], 'gzip')
    assert.equal(gunzipSync(Buffer.from(await response.body.arrayBuffer())).toString(), text)
    const aborted = await request(`${url}/abort`, { dispatcher: agent, headers: { 'accept-encoding': 'gzip' } })
    aborted.body.on('error', () => {})
    aborted.body.destroy(); await abortedClosed
    const afterAbort = await request(url, { dispatcher: agent })
    assert.equal(await afterAbort.body.text(), text)
  } finally {
    server.closeAllConnections()
    await agent.close()
    await new Promise(resolve => server.close(resolve))
  }
})

test('Stripe keeps nested form values and idempotency headers over real local HTTP', { timeout: 10_000 }, async () => {
  // This endpoint checks the SDK wire contract; it does not certify a Stripe payment.
  let received
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    received = { path: req.url, headers: req.headers, form: new URLSearchParams(Buffer.concat(chunks).toString()) }
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify({ id: 'pi_protocol_fixture', object: 'payment_intent' }))
  })
  try {
    server.listen(0, '127.0.0.1'); await once(server, 'listening')
    const Stripe = admin('stripe')
    const stripe = new Stripe('sk_test_protocol_fixture', {
      host: '127.0.0.1', port: server.address().port, protocol: 'http', maxNetworkRetries: 0,
    })
    await stripe.paymentIntents.create({
      amount: 120000, currency: 'vnd', metadata: { organizationId: 'STUVIN & Private Class = 4' },
      payment_method_types: ['card'],
    }, { idempotencyKey: 'stuvin-protocol-fixture' })
    assert.equal(received.path, '/v1/payment_intents')
    assert.equal(received.form.get('amount'), '120000')
    assert.equal(received.form.get('metadata[organizationId]'), 'STUVIN & Private Class = 4')
    assert.equal(received.form.get('payment_method_types[0]'), 'card')
    assert.equal(received.headers['idempotency-key'], 'stuvin-protocol-fixture')
  } finally {
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
  }
})

for (const [name, consumer, api] of [
  ['Expo CLI', expoPlist, cli('@expo/plist').default],
  ['Xcode', plist, simplePlist('plist')],
]) {
  test(`${name}: iOS plist preserves nested values, Unicode, binary data and dates`, () => {
    const value = {
      CFBundleDisplayName: 'STUVIN', CFBundleIdentifier: 'com.stuvin.app',
      NSCameraUsageDescription: 'STUVIN – Quét mã & xác nhận <lớp>',
      LSApplicationQueriesSchemes: ['stuvin', 'https'], PrivateClassCapacity: 4,
      UIBackgroundModes: [], UsesEncryption: false, Ratio: 1.5,
      Nested: { enabled: true }, Payload: Buffer.from('STUVIN'),
      BuildDate: new Date('2026-10-17T00:00:00.000Z'),
    }
    assert.deepEqual(api.parse(api.build(value)), value)
    assert.equal(api.parse('<plist><string>STUVIN\r\nPrivate Class</string></plist>'), 'STUVIN\nPrivate Class')
  })

  test(`${name}: XML rejects CDATA and entity-reference injection`, () => {
    const { DOMParser, XMLSerializer } = consumer('@xmldom/xmldom')
    const document = new DOMParser().parseFromString('<plist/>', 'application/xml')
    assert.throws(() => document.createCDATASection(']]><injected/>'), { code: 5 })
    const entity = document.createEntityReference('valid')
    entity.nodeName = 'x;<injected/>'
    const serializer = new XMLSerializer()
    // The maintained 0.8 and 0.9 branches have different serializer signatures.
    assert.throws(() => name === 'Expo CLI'
      ? serializer.serializeToString(entity, false, undefined, { requireWellFormed: true })
      : serializer.serializeToString(entity, { requireWellFormed: true }), { code: 11 })
  })
}

test('Metro reads actual PNG bytes and scaled assets through its public asset helpers', async () => {
  const assets = metro('./src/Assets.js')
  const file = join(root, 'apps/mobile/assets/icon.png')
  const content = readFileSync(file)
  const dimensions = assets.getAssetSize('png', content, file)
  assert.ok(dimensions.width > 0 && dimensions.height > 0)
  assert.throws(() => assets.getAssetSize('png', Buffer.alloc(0), file), /empty/)
  const dir = mkdtempSync(join(tmpdir(), 'stuvin-metro-assets-'))
  try {
    const scaled = join(dir, 'private-class@2x.png')
    writeFileSync(scaled, content)
    const result = await assets.getAssetData(scaled, 'images/private-class@2x.png', [], 'ios', '/assets')
    assert.equal(result.width, dimensions.width / 2)
    assert.equal(result.height, dimensions.height / 2)
    assert.deepEqual(result.scales, [2])
    assert.deepEqual(result.files, [scaled])
    assert.equal(result.httpServerLocation, '/assets/images')
    mkdirSync(join(dir, 'cache.zip'))
    const cached = join(dir, 'cache.zip/private-class@2x.png')
    writeFileSync(cached, content)
    const fromBuffer = await assets.getAssetData(cached, 'images/private-class@2x.png', [], 'android', '/assets')
    assert.equal(fromBuffer.width, result.width)
    assert.equal(fromBuffer.height, result.height)
    const textFile = join(dir, 'lesson.txt')
    writeFileSync(textFile, 'STUVIN')
    const nonImage = await assets.getAssetData(textFile, 'lesson.txt', [], 'ios', '/assets')
    assert.equal(nonImage.width, undefined)
    assert.equal(nonImage.height, undefined)
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

function imageBox(type, payload, size = payload.length + 8) {
  const buffer = Buffer.alloc(payload.length + 8)
  buffer.writeUInt32BE(size); buffer.write(type, 4); payload.copy(buffer, 8)
  return buffer
}

const zeroLengthIcns = Buffer.alloc(16)
zeroLengthIcns.write('icns'); zeroLengthIcns.writeUInt32BE(16, 4); zeroLengthIcns.write('icp4', 8)
const zeroLengthHeif = Buffer.concat([
  imageBox('ftyp', Buffer.from('heic\0\0\0\0')),
  imageBox('meta', Buffer.concat([Buffer.alloc(4), imageBox('iprp', imageBox('ipco', imageBox('free', Buffer.alloc(0), 0)))])),
])
const zeroLengthJxl = Buffer.concat([
  imageBox('JXL ', Buffer.from([13, 10, 135, 10])),
  imageBox('ftyp', Buffer.from('jxl \0\0\0\0')),
  imageBox('jxlp', Buffer.alloc(4), 0),
])

for (const [format, input] of [['ICNS', zeroLengthIcns], ['HEIF', zeroLengthHeif], ['JXL', zeroLengthJxl]]) {
  test(`Metro image parser rejects malformed ${format} without hanging the event loop`, { timeout: 5_000 }, async () => {
    // Bound vulnerable parsers to a disposable real thread so the regression
    // fails deterministically instead of blocking the entire CI process.
    const worker = new Worker(`
      const { parentPort, workerData } = require('node:worker_threads')
      const api = require(workerData.entry)
      try {
        (api.imageSize ?? api)(Buffer.from(workerData.input, 'base64'))
        parentPort.postMessage({ rejected: false })
      } catch (error) {
        parentPort.postMessage({ rejected: true, error: error.message })
      }
    `, { eval: true, workerData: { entry: metro.resolve('image-size'), input: input.toString('base64') } })
    try {
      const result = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`${format} parser did not terminate`)), 2_000)
        worker.once('message', value => { clearTimeout(timer); resolve(value) })
        worker.once('error', error => { clearTimeout(timer); reject(error) })
      })
      assert.equal(result.rejected, true)
      assert.match(result.error, /Invalid|invalid|unsupported/i)
    } finally { await worker.terminate() }
  })
}

test('Prisma merge handles cyclic input without exhausting the JavaScript stack', () => {
  const db = createRequire(join(root, 'packages/db/package.json'))
  const prisma = createRequire(db.resolve('prisma/package.json'))
  const config = createRequire(prisma.resolve('@prisma/config/package.json'))
  const { deepmerge } = config('deepmerge-ts')
  const left = { name: 'STUVIN' }, right = { capacity: 4 }
  left.self = left; right.self = right
  const result = deepmerge(left, right)
  assert.equal(result.name, 'STUVIN')
  assert.equal(result.capacity, 4)
  assert.equal(result.self, result)
  assert.equal(left.self, left)
  assert.equal(left.capacity, undefined)
})

test('Prisma config still loads actual config files', async () => {
  const db = createRequire(join(root, 'packages/db/package.json'))
  const prisma = createRequire(db.resolve('prisma/package.json'))
  const { loadConfigFromFile } = prisma('@prisma/config')
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'stuvin-prisma-config-')))
  try {
    writeFileSync(join(dir, 'prisma.config.js'), 'module.exports = { schema: "schema.prisma", migrations: { path: "migrations" } }\n')
    const result = await loadConfigFromFile({ configRoot: dir })
    assert.equal(result.error, undefined)
    assert.equal(result.config.schema, join(dir, 'schema.prisma'))
    assert.equal(result.config.migrations.path, join(dir, 'migrations'))
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
