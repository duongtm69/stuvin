import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Buffer } from 'node:buffer'
import { constants, createHash, generateKeyPairSync, privateEncrypt, sign, verify } from 'node:crypto'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const mobile = createRequire(join(root, 'apps/mobile/package.json'))
const expo = createRequire(mobile.resolve('expo/package.json'))
const cli = createRequire(expo.resolve('@expo/cli/package.json'))
const glob = createRequire(cli.resolve('fast-glob/package.json'))
const micromatch = createRequire(glob.resolve('micromatch/package.json'))
const braces = micromatch('braces')
const forge = cli('node-forge')
const keys = generateKeyPairSync('rsa', { modulusLength: 2048, publicExponent: 3 })
const privatePem = keys.privateKey.export({ format: 'pem', type: 'pkcs1' })
const publicPem = keys.publicKey.export({ format: 'pem', type: 'pkcs1' })
const publicKey = forge.pki.publicKeyFromPem(publicPem)
const message = Buffer.from('STUVIN signed dependency regression')
const digest = createHash('sha256').update(message).digest()

function signedDigestInfo({ nullParameter = true, extra = false } = {}) {
  const { asn1 } = forge
  const create = (type, constructed, value) => asn1.create(asn1.Class.UNIVERSAL, type, constructed, value)
  const algorithm = [create(asn1.Type.OID, false, asn1.oidToDer(forge.oids.sha256).getBytes())]
  if (nullParameter) algorithm.push(create(asn1.Type.NULL, false, ''))
  if (extra) algorithm.push(create(asn1.Type.OCTETSTRING, false, 'STUVIN extra nested data'))
  const info = create(asn1.Type.SEQUENCE, true, [
    create(asn1.Type.SEQUENCE, true, algorithm),
    create(asn1.Type.OCTETSTRING, false, digest.toString('binary')),
  ])
  return privateEncrypt({ key: keys.privateKey, padding: constants.RSA_PKCS1_PADDING },
    Buffer.from(asn1.toDer(info).getBytes(), 'binary'))
}

test('Forge accepts native RSA signatures and both existing SHA-256 parameter forms', () => {
  const signature = sign('sha256', message, keys.privateKey)
  assert.equal(verify('sha256', message, keys.publicKey, signature), true)
  assert.equal(publicKey.verify(digest.toString('binary'), signature.toString('binary')), true)
  assert.equal(publicKey.verify(digest.toString('binary'), signedDigestInfo().toString('binary')), true)
  assert.equal(publicKey.verify(digest.toString('binary'), signedDigestInfo({ nullParameter: false }).toString('binary')), true)
  const changed = createHash('sha256').update('STUVIN altered bytes').digest('binary')
  assert.equal(publicKey.verify(changed, signature.toString('binary')), false)
})

for (const nullParameter of [true, false]) {
  test(`Forge rejects unconsumed nested DigestAlgorithm fields (NULL ${nullParameter})`, () => {
    const signature = signedDigestInfo({ nullParameter, extra: true })
    assert.equal(verify('sha256', message, keys.publicKey, signature), false)
    assert.throws(() => publicKey.verify(digest.toString('binary'), signature.toString('binary')), /DigestInfo/)
  })
}

test('Expo code-signing still generates, validates and signs with actual certificates', () => {
  const api = cli('@expo/code-signing-certificates')
  const keyPair = api.convertKeyPairPEMToKeyPair({ privateKeyPEM: privatePem, publicKeyPEM: publicPem })
  const certificate = api.generateSelfSignedCodeSigningCertificate({
    keyPair, commonName: 'STUVIN test certificate',
    validityNotBefore: new Date(Date.now() - 60_000), validityNotAfter: new Date(Date.now() + 60_000),
  })
  api.validateSelfSignedCertificate(certificate, keyPair)
  const certificatePem = api.convertCertificateToCertificatePEM(certificate)
  const parsed = api.convertCertificatePEMToCertificate(certificatePem)
  assert.equal(parsed.subject.getField('CN').value, 'STUVIN test certificate')
  assert.equal(parsed.verify(parsed), true)
  const signature = api.signBufferRSASHA256AndVerify(keyPair.privateKey, certificate, message)
  assert.equal(verify('sha256', message, keys.publicKey, Buffer.from(signature, 'base64')), true)
  const csr = api.generateCSR(keyPair, 'STUVIN test CSR')
  assert.equal(api.convertCSRPEMToCSR(api.convertCSRToCSRPEM(csr)).verify(), true)
})

test('Braces keeps normal glob expansion, compilation and nested round trips', () => {
  assert.deepEqual(braces.expand('class/{private,group}/{a,b}'), [
    'class/private/a', 'class/private/b', 'class/group/a', 'class/group/b',
  ])
  const regex = new RegExp(`^${braces.compile('class/{private,group}/{a,b}')}$`)
  assert.equal(regex.test('class/private/a'), true)
  assert.equal(regex.test('class/other/a'), false)
  const nested = '{'.repeat(32) + 'a,b' + '}'.repeat(32)
  assert.equal(braces.stringify(braces.parse(nested)), nested)
  const boundary = '{'.repeat(511) + 'a,b' + '}'.repeat(511)
  assert.equal(braces.stringify(boundary), boundary)
  assert.equal(typeof braces.compile(boundary), 'string')
  assert.equal(braces.expand(boundary).length, 2)
  assert.throws(() => braces.parse('{'.repeat(512) + 'a' + '}'.repeat(512)), SyntaxError)
})

for (const method of ['parse', 'compile', 'expand', 'stringify']) {
  test(`Braces ${method} bounds brace and parenthesis nesting before stack exhaustion`, () => {
    for (const [open, close] of [['{', '}'], ['(', ')']]) {
      const nested = open.repeat(4_000) + 'a' + close.repeat(4_000)
      assert.throws(() => braces[method](nested), error => error instanceof SyntaxError && /maximum depth/.test(error.message))
    }
  })
}

for (const method of ['compile', 'expand', 'stringify']) {
  test(`Braces ${method} also bounds callers supplying an AST directly`, () => {
    let ast = { type: 'root', nodes: [] }
    for (let index = 0; index < 4_000; index++) ast = { type: 'root', nodes: [ast] }
    assert.throws(() => braces[method](ast), error => error instanceof SyntaxError && /maximum depth/.test(error.message))
  })
}
