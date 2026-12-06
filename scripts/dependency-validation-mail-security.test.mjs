import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pathToFileURL } from 'node:url'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { spawn } from 'node:child_process'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const web = createRequire(join(root, 'apps/web/package.json'))
const admin = createRequire(join(root, 'apps/admin/package.json'))
const mobile = createRequire(join(root, 'apps/mobile/package.json'))
const expo = createRequire(mobile.resolve('expo/package.json'))
const cli = createRequire(expo.resolve('@expo/cli/package.json'))
const auth = createRequire(web.resolve('better-auth'))

// Actual consumer paths, including the v4 subpath bundled inside Zod v3.
for (const [name, load, generation] of [
  ['Web v3 CJS', () => web('zod'), 3],
  ['Admin v3 ESM', () => import(pathToFileURL(join(dirname(admin.resolve('zod/package.json')), 'index.js')).href), 3],
  ['bundled v4', () => web('zod/v4'), 4],
  ['bundled v4 ESM', () => import(pathToFileURL(join(dirname(web.resolve('zod/package.json')), 'v4/index.js')).href), 4],
  ['auth v4', () => auth('zod'), 4],
]) {
  test(`${name}: oversized arrays fail before visiting elements in sync and async parsing`, async () => {
    const { z } = await load()
    let visits = 0
    const element = z.string().refine(() => { visits++; return false })
    for (const schema of [z.array(element).max(2), z.array(element).length(2)]) {
      visits = 0
      const result = schema.safeParse(Array(1000).fill('invalid'))
      assert.equal(result.success, false); assert.equal(visits, 0)
      assert.equal(result.error.issues.length, 1); assert.equal(result.error.issues[0].code, 'too_big')
      const asyncResult = await schema.safeParseAsync(Array(1000).fill('invalid'))
      assert.equal(asyncResult.success, false); assert.equal(visits, 0)
      const nested = z.object({ items: schema }).safeParse({ items: Array(1000).fill('invalid') })
      assert.equal(nested.success, false); assert.equal(visits, 0)
      assert.deepEqual(nested.error.issues[0].path, ['items'])
    }
  })
  test(`${name}: oversized sets fail before visiting elements and valid nested collections still parse`, async () => {
    const { z } = await load()
    let visits = 0
    const schema = z.set(z.string().refine(() => { visits++; return false })).max(2)
    const result = await schema.safeParseAsync(new Set(Array.from({ length: 1000 }, (_, i) => String(i))))
    assert.equal(result.success, false); assert.equal(visits, 0); assert.equal(result.error.issues.length, 1)
    assert.deepEqual(z.object({ items: z.array(z.string()).max(2) }).parse({ items: ['Private Class'] }), { items: ['Private Class'] })
    assert.equal(z.array(z.number()).max(2).safeParse(['wrong']).success, false)
    assert.equal(z.array(z.string()).min(2).safeParse(['one']).success, false)
    if (generation === 4) {
      const map = z.map(z.string().refine(() => { visits++; return false }), z.string()).check(z.maxSize(2))
      const mapResult = await map.safeParseAsync(new Map(Array.from({ length: 1000 }, (_, i) => [String(i), 'value'])))
      assert.equal(mapResult.success, false); assert.equal(visits, 0); assert.equal(mapResult.error.issues.length, 1)
      // Preserve a deliberate transformation before the size check.
      assert.deepEqual(z.array(z.number()).overwrite(items => items.slice(0, 2)).max(2).parse([1, 2, 3]), [1, 2])
    }
  })
}

const recipients = nodes => nodes.flatMap(node => node.group ? recipients(node.group) : [node.address])
for (const [name, input, expected] of [
  ['nested comment', 'Victim (x(y) <evil@evil.com>) <v@victim.com>', 'v@victim.com'],
  ['group comment', 'G: (a; <evil@evil.com>) <v@victim.com>;', 'v@victim.com'],
  ['quoted angle', '<"a@evil.com>"@good.com>', '"a@evil.com>"@good.com'],
]) {
  test(`Admin mail parser preserves the intended recipient through ${name}`, () => {
    assert.deepEqual(recipients(admin('nodemailer/lib/addressparser')(input)), [expected])
  })
}

test('Expo Undici rejects excessive encodings without killing a caller that catches fetch rejection', { timeout: 10_000 }, async () => {
  const server = createServer((_req, res) => {
    res.writeHead(200, { 'content-encoding': Array(6).fill('gzip').join(', '), 'content-length': '100', connection: 'close' })
    res.end()
  })
  try {
    server.listen(0, '127.0.0.1'); await once(server, 'listening')
    const code = `const {fetch}=require(process.env.STUVIN_SECURITY_UNDICI);(async()=>{try{await fetch(process.env.STUVIN_SECURITY_ENDPOINT)}catch{}await new Promise(r=>setTimeout(r,100));console.log('CALLER_SURVIVED')})().catch(()=>process.exitCode=2)`
    const child = spawn(process.execPath, ['--max-old-space-size=64', '-e', code], {
      env: { ...process.env, STUVIN_SECURITY_UNDICI: cli.resolve('undici'), STUVIN_SECURITY_ENDPOINT: `http://127.0.0.1:${server.address().port}` },
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = '', stderr = ''
    child.stdout.on('data', data => { stdout += data }); child.stderr.on('data', data => { stderr += data })
    const [exitCode] = await once(child, 'exit')
    assert.equal(exitCode, 0, stderr); assert.match(stdout, /CALLER_SURVIVED/)
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)) }
})
