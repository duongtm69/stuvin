import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, writeFileSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { Buffer } from 'node:buffer'
import { gzipSync, gunzipSync } from 'node:zlib'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const enabled = process.env.STUVIN_RUN_RECOVERY_INTEGRATION === 'true'
let owner, app
if (enabled) {
  owner = new URL(process.env.DATABASE_URL ?? '')
  app = new URL(process.env.APP_DATABASE_URL ?? '')
  assert.ok([owner, app].every((url) => ['localhost', '127.0.0.1'].includes(url.hostname)
    && /^\/stuvin_web_gate_[a-z0-9_]+$/.test(url.pathname)))
  assert.equal(owner.pathname, app.pathname)
  assert.equal(owner.username, 'stuvin')
  assert.equal(app.username, 'stuvin_app')
  assert.match(process.env.PG_CONTAINER ?? '', /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/)
}
const nonce = `${process.pid}_${Date.now()}`
const historyOrg = `recovery_history_org_${nonce}`
const historyCustomer = `recovery_history_customer_${nonce}`
const foreignHistoryOrg = `recovery_history_foreign_org_${nonce}`
const foreignHistoryCustomer = `recovery_history_foreign_customer_${nonce}`
const historyJournal = `recovery_history_email_${nonce}`
const historyVerification = `recovery_history_verification_${nonce}`
// Reparse CHECK expressions in an empty table with identical column types.
// PostgreSQL may move a varchar[] -> text[] cast onto each ARRAY element during dump/restore.
// Compare that server-normalized form while retaining names, validation and every other constraint.
const constraintsSql = `
CREATE TEMP TABLE recovery_check_context (placeholder integer);
CREATE FUNCTION pg_temp.recovery_check_definition(input_oid oid) RETURNS text LANGUAGE plpgsql AS $fn$
DECLARE definition text; kind text; relation regclass; canonical text;
BEGIN
  SELECT pg_get_constraintdef(oid),contype::text,conrelid::regclass INTO definition,kind,relation
    FROM pg_constraint WHERE oid=input_oid;
  IF kind<>'c' OR relation::oid=0 THEN RETURN definition; END IF;
  EXECUTE format('CREATE TEMP TABLE recovery_check_roundtrip (LIKE %s)',relation);
  EXECUTE format('ALTER TABLE pg_temp.recovery_check_roundtrip ADD CONSTRAINT recovery_check %s',definition);
  SELECT pg_get_constraintdef(oid) INTO canonical FROM pg_constraint
    WHERE conrelid='pg_temp.recovery_check_roundtrip'::regclass AND conname='recovery_check';
  EXECUTE 'DROP TABLE pg_temp.recovery_check_roundtrip';
  RETURN canonical;
END $fn$;
SELECT coalesce(jsonb_agg(jsonb_build_array(c.conrelid::regclass::text,c.conname,pg_temp.recovery_check_definition(c.oid),c.convalidated)
ORDER BY c.conrelid::regclass::text,c.conname)::text,'[]')
FROM pg_constraint c JOIN pg_namespace n ON n.oid=c.connamespace
WHERE n.nspname='public' AND c.contype IN ('f','c','p','u','x');`
const restored = `stuvin_web_gate_restore_${nonce}`
const sqlFailure = `stuvin_web_gate_sqlfail_${nonce}`
const grantFailure = `stuvin_web_gate_grantfail_${nonce}`
const receiptGrantFailure = `stuvin_web_gate_receiptgrant_${nonce}`
const verificationGrantFailure = `stuvin_web_gate_verifygrant_${nonce}`
const verificationTriggerFailure = `stuvin_web_gate_verifytrigger_${nonce}`
const deniedTarget = `stuvin_web_gate_denied_${nonce}`
const tuitionTriggerFailure = `stuvin_web_gate_tuitiontrigger_${nonce}`
const tuitionForeignKeyFailure = `stuvin_web_gate_tuitionfk_${nonce}`
const financialGrantFailure = `stuvin_web_gate_financegrant_${nonce}`
const financialTriggerFailure = `stuvin_web_gate_financetrigger_${nonce}`
const ownedTargets = new Set()
const targets = [financialGrantFailure, financialTriggerFailure, tuitionTriggerFailure, tuitionForeignKeyFailure, restored, sqlFailure, grantFailure, receiptGrantFailure, verificationGrantFailure, verificationTriggerFailure, deniedTarget]
let dir, archive
const run = (script, args = [], env = {}) => {
  const trackedTarget = script === 'db-restore.sh' && targets.includes(args[1]) ? args[1] : null
  const absentBefore = trackedTarget !== null && !exists(trackedTarget)
  const result = spawnSync('bash', [join(root, 'scripts', script), ...args], {
    cwd: root, env: { ...process.env, ...env }, encoding: 'utf8', maxBuffer: 2 * 1024 * 1024,
  })
  if (absentBefore && exists(trackedTarget)) ownedTargets.add(trackedTarget)
  if (result.error) throw result.error
  return result
}
const sql = (database, input) => {
  const result = spawnSync('docker', ['exec', '-i', process.env.PG_CONTAINER, 'psql', '-X', '-v', 'ON_ERROR_STOP=1',
    '-U', owner.username, '-d', database, '-qAt'], { input, encoding: 'utf8', maxBuffer: 2 * 1024 * 1024 })
  assert.equal(result.status, 0, result.stderr)
  return result.stdout.trim()
}
const exists = (database) => sql('postgres', `SELECT count(*) FROM pg_database WHERE datname='${database}'`) === '1'
const writeArchive = (filename, bytes, checksum = true) => {
  const path = join(dir, filename)
  writeFileSync(path, bytes, { mode: 0o600 })
  if (checksum) writeFileSync(`${path}.sha256`, `${createHash('sha256').update(bytes).digest('hex')}  ${filename}\n`, { mode: 0o600 })
  return path
}

before(() => {
  if (!enabled) return
  sql(owner.pathname.slice(1), `
BEGIN;
INSERT INTO organizations(id,slug,name,"createdAt","updatedAt") VALUES ('${historyOrg}','${historyOrg}','STUVIN recovery history fixture',now(),now()),
 ('${foreignHistoryOrg}','${foreignHistoryOrg}','STUVIN recovery foreign fixture',now(),now());
INSERT INTO customer_profiles(id,"organizationId","fullName","createdAt","updatedAt")
VALUES ('${historyCustomer}','${historyOrg}','STUVIN recovery customer fixture',now(),now()),
 ('${foreignHistoryCustomer}','${foreignHistoryOrg}','STUVIN recovery foreign customer fixture',now(),now());
INSERT INTO email_dispatches(id,scope,"scopeKey","organizationId","commandKey",purpose,"payloadHash","payloadKeyId","payloadExpiresAt",state,"providerMessageId","firstAttemptAt","attemptCount","acceptedAt","deliveredAt","historyPurgedAt","historyClosedAt","attemptProofRegistered","updatedAt")
VALUES ('${historyJournal}','TENANT','tenant:${historyOrg}','${historyOrg}','restore-proof','recovery_fixture',repeat('a',64),'fixture-key',now()-interval '181 days','DELIVERED','fixture_${nonce}',now()-interval '182 days',1,now()-interval '182 days',now()-interval '181 days',now(),now()-interval '181 days',true,now());
INSERT INTO email_dispatch_verifications(id,"dispatchId","scopeKey","actorId","snapshotHash",outcome,"providerMessageId","providerCreatedAt","lastEvent","proposedState",evidence,"checkedAt","createdAt","expiresAt","appliedAt","appliedBy","previousState","resultState")
VALUES ('${historyVerification}','${historyJournal}','tenant:${historyOrg}','recovery-fixture',repeat('b',64),'VERIFIED','fixture_${nonce}',now()-interval '182 days','delivered','DELIVERED','[{"verdict":"MATCH"}]',now()-interval '181 days',now()-interval '181 days',now()-interval '181 days'+interval '5 minutes',now()-interval '181 days','recovery-fixture','UNKNOWN','DELIVERED');
COMMIT;`)
  dir = mkdtempSync(join(tmpdir(), 'stuvin-recovery-test-'))
  archive = join(dir, 'stuvin_prod_backup_roundtrip.sql.gz')
  const result = run('db-backup.sh', [], { BACKUP_DIR: dir, BACKUP_FILENAME: 'stuvin_prod_backup_roundtrip.sql.gz' })
  assert.equal(result.status, 0, result.stderr)
})

after(() => {
  if (!enabled) return
  for (const target of ownedTargets) sql('postgres', `DROP DATABASE IF EXISTS "${target}"`)
  sql(owner.pathname.slice(1), `BEGIN; DELETE FROM email_dispatches WHERE id='${historyJournal}'; DELETE FROM customer_profiles WHERE id IN ('${historyCustomer}','${foreignHistoryCustomer}') AND \"organizationId\" IN ('${historyOrg}','${foreignHistoryOrg}'); DELETE FROM organizations WHERE id IN ('${historyOrg}','${foreignHistoryOrg}'); COMMIT;`)
})

test('restores all table counts, policies and role ACLs from a real backup', { skip: !enabled }, () => {
  assert.equal(statSync(archive).mode & 0o777, 0o600)
  assert.equal(statSync(`${archive}.sha256`).mode & 0o777, 0o600)
  const result = run('db-restore.sh', [archive, restored])
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /app role verified/)
  const counts = `SELECT format('SELECT %L || ' || quote_literal(':') || ' || count(*)::text FROM %I.%I;', tablename, schemaname, tablename)
FROM pg_tables WHERE schemaname='public' ORDER BY tablename;
\\gexec
`
  assert.equal(sql(restored, counts), sql(owner.pathname.slice(1), counts))
  const policies = `SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY tablename, policyname)::text,'[]') FROM pg_policies p WHERE schemaname='public';`
  assert.equal(sql(restored, policies), sql(owner.pathname.slice(1), policies))
  const acls = `SELECT coalesce(jsonb_agg(jsonb_build_array(c.relname,c.relacl,c.relrowsecurity,c.relforcerowsecurity) ORDER BY c.relname)::text,'[]')
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','S');`
  assert.equal(sql(restored, acls), sql(owner.pathname.slice(1), acls))
  const columnAcls = `SELECT coalesce(jsonb_agg(jsonb_build_array(c.relname,a.attname,a.attacl) ORDER BY c.relname,a.attnum)::text,'[]')
FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND a.attnum>0 AND NOT a.attisdropped;`
  assert.equal(sql(restored, columnAcls), sql(owner.pathname.slice(1), columnAcls))
  // Include scoped SET NULL and native CHECKs, including retained attempt proof.
  assert.equal(sql(restored, constraintsSql), sql(owner.pathname.slice(1), constraintsSql))
  const compacted = `SELECT jsonb_build_array("attemptProofRegistered","historyPurgedAt","historyClosedAt",state,"providerMessageId","attemptCount","firstAttemptAt","payloadHash","commandKey")::text FROM email_dispatches WHERE id='${historyJournal}';`
  assert.equal(sql(restored, compacted), sql(owner.pathname.slice(1), compacted))
  const verification = `SELECT to_jsonb(v)::text FROM email_dispatch_verifications v WHERE id='${historyVerification}'`
  assert.equal(sql(restored, verification),sql(owner.pathname.slice(1),verification))
  assert.equal(sql(restored, `SELECT count(*) FROM email_dispatch_attempts WHERE "dispatchId"='${historyJournal}'`), '0')
})

test('constraint comparison detects a changed CHECK and rolls the probe back', { skip: !enabled }, () => {
  const original = sql(restored, constraintsSql)
  const altered = sql(restored, `BEGIN;
ALTER TABLE email_dispatches DROP CONSTRAINT email_dispatch_retained_attempt_proof;
ALTER TABLE email_dispatches ADD CONSTRAINT email_dispatch_retained_attempt_proof CHECK (true);
${constraintsSql}
ROLLBACK;`)
  assert.notEqual(altered, original)
  assert.equal(sql(restored, constraintsSql), original)
})

test('refuses restored receipt ingress with widened app-role privileges', { skip: !enabled }, () => {
  assert.equal(sql(owner.pathname.slice(1), "SELECT to_regclass('public.email_dispatch_provider_receipts') IS NOT NULL"), 't')
  const bytes = gzipSync(Buffer.concat([gunzipSync(readFileSync(archive)), Buffer.from('\nGRANT UPDATE ON public.email_dispatch_provider_receipts TO stuvin_app;\n')]))
  const unsafe = writeArchive('unsafe-receipt-grants.sql.gz', bytes)
  const result = run('db-restore.sh', [unsafe, receiptGrantFailure])
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /Restored email receipt ingress permissions are unsafe/)
})

test('rejects restored app writes to trusted provider evidence', { skip: !enabled }, () => {
  const bytes = gzipSync(Buffer.concat([gunzipSync(readFileSync(archive)), Buffer.from('\nGRANT UPDATE(outcome) ON public.email_dispatch_verifications TO stuvin_app;\n')]))
  const unsafe = writeArchive('unsafe-verification-grants.sql.gz', bytes)
  const result = run('db-restore.sh', [unsafe, verificationGrantFailure])
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /Restored email provider verification permissions are unsafe/)
})

test('rejects restored verification history with its immutable trigger disabled', { skip: !enabled }, () => {
  const bytes = gzipSync(Buffer.concat([gunzipSync(readFileSync(archive)), Buffer.from('\nALTER TABLE public.email_dispatch_verifications DISABLE TRIGGER email_verification_immutable;\n')]))
  const unsafe = writeArchive('unsafe-verification-trigger.sql.gz', bytes)
  const result = run('db-restore.sh', [unsafe, verificationTriggerFailure])
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /Restored email provider verification permissions are unsafe/)
})

test('refuses an existing target without changing its data', { skip: !enabled }, () => {
  const beforeCount = sql(restored, 'SELECT count(*) FROM organizations')
  const result = run('db-restore.sh', [archive, restored])
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /Target already exists/)
  assert.equal(sql(restored, 'SELECT count(*) FROM organizations'), beforeCount)
})

test('refuses a missing checksum and checksum mismatch before database creation', { skip: !enabled }, () => {
  const missing = writeArchive('missing.sql.gz', readFileSync(archive), false)
  assert.match(run('db-restore.sh', [missing, deniedTarget]).stderr, /sha256 file is required/)
  writeFileSync(`${missing}.sha256`, `${'0'.repeat(64)}  missing.sql.gz\n`, { mode: 0o600 })
  const mismatch = run('db-restore.sh', [missing, deniedTarget])
  assert.notEqual(mismatch.status, 0)
  assert.match(mismatch.stderr, /checksum mismatch/)
  assert.equal(exists(deniedTarget), false)
})

test('aborts and rolls back the complete SQL stream on an injected SQL failure', { skip: !enabled }, () => {
  const bytes = gzipSync(Buffer.concat([gunzipSync(readFileSync(archive)), Buffer.from('\nSELECT 1/0;\n')]))
  const invalid = writeArchive('sql-error.sql.gz', bytes)
  const result = run('db-restore.sh', [invalid, sqlFailure])
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /division by zero/)
  assert.doesNotMatch(result.stdout, /Restore checks passed/)
  assert.equal(sql(sqlFailure, "SELECT count(*) FROM pg_tables WHERE schemaname='public'"), '0')
})

test('fails real app permission errors instead of converting them into zero visible rows', { skip: !enabled }, () => {
  const bytes = gzipSync(Buffer.concat([gunzipSync(readFileSync(archive)), Buffer.from('\nREVOKE SELECT ON public.customer_profiles FROM stuvin_app;\n')]))
  const invalid = writeArchive('missing-app-grant.sql.gz', bytes)
  const result = run('db-restore.sh', [invalid, grantFailure])
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /permission denied for table customer_profiles/)
  assert.doesNotMatch(result.stdout, /Restore checks passed/)
})

test('refuses the source target and an unsafe database identifier', { skip: !enabled }, () => {
  const source = run('db-restore.sh', [archive, owner.pathname.slice(1)])
  assert.notEqual(source.status, 0)
  assert.match(source.stderr, /source\/production target/)
  const unsafe = run('db-restore.sh', [archive, `${deniedTarget};DROP DATABASE postgres`])
  assert.notEqual(unsafe.status, 0)
  assert.match(unsafe.stderr, /Invalid target database name/)
})

test('refuses a Docker container that does not serve the selected URL endpoint', { skip: !enabled }, () => {
  const wrong = new URL(owner)
  wrong.port = owner.port === '65431' ? '65430' : '65431'
  const result = run('db-backup.sh', [], { DATABASE_URL: wrong.toString(), BACKUP_DIR: dir, BACKUP_FILENAME: 'wrong-endpoint.sql.gz' })
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /mismatched Docker database endpoint/)
})


test('rejects restored tuition assignments when the kind guard is disabled', { skip: !enabled }, () => {
  assert.equal(sql(owner.pathname.slice(1), "SELECT EXISTS(SELECT 1 FROM pg_trigger WHERE tgrelid='public.class_schedules'::regclass AND tgname='tuition_class_assignment_kind' AND tgenabled='O')"), 't')
  const bytes = gzipSync(Buffer.concat([gunzipSync(readFileSync(archive)), Buffer.from('\nALTER TABLE public.class_schedules DISABLE TRIGGER tuition_class_assignment_kind;\n')]))
  const unsafe = writeArchive('unsafe-tuition-trigger.sql.gz', bytes)
  const result = run('db-restore.sh', [unsafe, tuitionTriggerFailure])
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /Restored tuition assignment ownership\/kind guards are unsafe/)
})

test('rejects restored tuition foreign keys that clear required tenant ownership', { skip: !enabled }, () => {
  const bytes = gzipSync(Buffer.concat([gunzipSync(readFileSync(archive)), Buffer.from(`
ALTER TABLE public.class_schedules DROP CONSTRAINT tuition_class_ledger_tenant_fkey;
ALTER TABLE public.class_schedules ADD CONSTRAINT tuition_class_ledger_tenant_fkey
 FOREIGN KEY ("tuitionLedgerId","organizationId") REFERENCES public.tuition_ledgers(id,"organizationId")
 ON UPDATE CASCADE ON DELETE SET NULL;
`)]))
  const unsafe = writeArchive('unsafe-tuition-setnull.sql.gz', bytes)
  const result = run('db-restore.sh', [unsafe, tuitionForeignKeyFailure])
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /Restored tuition assignment ownership\/kind guards are unsafe/)
})


test('rejects restored financial evidence with a widened column grant', { skip: !enabled }, () => {
  const bytes = gzipSync(Buffer.concat([gunzipSync(readFileSync(archive)), Buffer.from('\nGRANT UPDATE("payloadHash") ON public.tuition_configuration_revisions TO stuvin_app;\n')]))
  const unsafe = writeArchive('unsafe-financial-column-grant.sql.gz', bytes)
  const result = run('db-restore.sh', [unsafe, financialGrantFailure])
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /Immutable evidence privileges widened for tuition_configuration_revisions/)
})

test('rejects restored agreement history with its validation trigger disabled', { skip: !enabled }, () => {
  const bytes = gzipSync(Buffer.concat([gunzipSync(readFileSync(archive)), Buffer.from('\nALTER TABLE public.enrollment_billing_agreements DISABLE TRIGGER enrollment_billing_validate;\n')]))
  const unsafe = writeArchive('unsafe-agreement-trigger.sql.gz', bytes)
  const result = run('db-restore.sh', [unsafe, financialTriggerFailure])
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /Immutable evidence trigger missing or disabled: enrollment_billing_agreements.enrollment_billing_validate/)
})
