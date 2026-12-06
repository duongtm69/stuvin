import { before, after, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID, createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const enabled = process.env.STUVIN_RUN_MIGRATION_INTEGRATION === 'true'
const nonce = randomUUID().replaceAll('-', '')
const failedMigration = `20991021000000_pipeline_failure_${nonce}`
const migration121 = '20261021010000_tuition_course_assignments'
let owner, dir, baseline
if (enabled) {
  owner = new URL(process.env.DATABASE_URL ?? '')
  assert.equal(owner.username, 'stuvin')
  assert.equal(owner.port, '5434')
  assert.ok(['127.0.0.1', 'localhost'].includes(owner.hostname))
  assert.match(owner.pathname, /^\/stuvin_web_gate_[a-z0-9_]+$/)
  assert.equal(process.env.PG_CONTAINER, 'stuvin_local_postgres')
}
const sql = (input) => {
  const result = spawnSync('docker', ['exec', '-i', 'stuvin_local_postgres', 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-U', 'stuvin', '-d', owner.pathname.slice(1), '-qAt'], { input, encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 })
  assert.ifError(result.error)
  assert.equal(result.status, 0, result.stderr)
  return result.stdout.trim()
}
const snapshot = () => sql(`SELECT format($hash$SELECT jsonb_build_array(%L,count(*),encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(r) ORDER BY to_jsonb(r)::text)::text,'[]'),'UTF8')),'hex')) FROM public.%I r;$hash$,tablename,tablename) FROM pg_tables WHERE schemaname='public' ORDER BY tablename
\\gexec
SELECT jsonb_agg(jsonb_build_array(migration_name,checksum,finished_at,rolled_back_at) ORDER BY migration_name)::text FROM _prisma_migrations;
SELECT jsonb_agg(jsonb_build_array(c.relname,c.relacl,c.relrowsecurity,c.relforcerowsecurity) ORDER BY c.relname)::text FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r';
SELECT jsonb_agg(jsonb_build_array(c.relname,a.attname,a.attacl) ORDER BY c.relname,a.attnum)::text FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind='r' AND a.attnum>0 AND NOT a.attisdropped;
SELECT jsonb_agg(to_jsonb(p) ORDER BY tablename,policyname)::text FROM pg_policies p WHERE schemaname='public';`)
const run = (args = [], overrides = {}, workspace = root) => {
  const result = spawnSync('bash', [join(workspace, 'scripts/safe-migrate.sh'), ...args], {
    cwd: workspace, env: { ...process.env, FORCE_DESTRUCTIVE: 'false', BACKUP_DIR: join(dir, 'default-case-backups'), ...overrides }, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024,
  })
  assert.ifError(result.error)
  return result
}
const noSuccess = (result) => {
  assert.notEqual(result.status, 0)
  assert.doesNotMatch(result.stdout, /migration pipeline completed/)
}
// Copy production scripts, Prisma schema and all migration files; use installed real CLI dependencies.
// Faults below are staged SQL/package metadata in this private workspace, never fake database/CLI responses.
const workspace = (label) => {
  const path = join(dir, label)
  mkdirSync(join(path, 'scripts'), { recursive: true })
  mkdirSync(join(path, 'packages/db/src/rls'), { recursive: true })
  for (const file of ['safe-migrate.sh', 'db-backup.sh', 'db-apply-rls.sh', 'db-recovery-common.sh', 'db-recovery-connection.mjs', 'db-migration-destructive-scan.mjs', 'db-migration-checksums.mjs', 'db-migration-connectivity.mjs']) cpSync(join(root, 'scripts', file), join(path, 'scripts', file))
  for (const file of ['apply-rls.sql', 'verify-rls.sql']) cpSync(join(root, 'packages/db/src/rls', file), join(path, 'packages/db/src/rls', file))
  cpSync(join(root, 'packages/db/prisma'), join(path, 'packages/db/prisma'), { recursive: true })
  cpSync(join(root, 'packages/db/package.json'), join(path, 'packages/db/package.json'))
  const packageManager = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).packageManager
  writeFileSync(join(path, 'package.json'), JSON.stringify({ name: '@stuvin/migration-pipeline-fixture', private: true, packageManager }))
  writeFileSync(join(path, 'pnpm-workspace.yaml'), "packages:\n  - 'packages/*'\n")
  symlinkSync(join(root, 'node_modules'), join(path, 'node_modules'), 'dir')
  symlinkSync(join(root, 'packages/db/node_modules'), join(path, 'packages/db/node_modules'), 'dir')
  return path
}

before(() => {
  if (!enabled) return
  assert.equal(sql("SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL"), '121')
  assert.equal(sql("SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL"), '0')
  dir = mkdtempSync(join(tmpdir(), 'stuvin-migration-pipeline-'))
  baseline = snapshot()
})
after(() => {
  if (!enabled) return
  assert.equal(snapshot(), baseline, 'Migration faults must be cleaned; tenant/business rows must remain unchanged')
})

test('requires an explicit URL instead of selecting an arbitrary database container', { skip: !enabled }, () => {
  const result = run([], { DATABASE_URL: '' })
  noSuccess(result)
  assert.match(result.stderr, /DATABASE_URL must explicitly select/)
  assert.doesNotMatch(result.stdout, /\[1\/6\]/)
})
test('rejects unknown arguments without running the pipeline', { skip: !enabled }, () => {
  const result = run(['--unknown'])
  noSuccess(result)
  assert.match(result.stderr, /Usage: safe-migrate.sh/)
  assert.doesNotMatch(result.stdout, /\[1\/6\]/)
})
test('rejects a different schema before Prisma and recovery can disagree on the target', { skip: !enabled }, () => {
  const wrong = new URL(owner); wrong.searchParams.set('schema', 'other_schema')
  const result = run([], { DATABASE_URL: wrong.toString() })
  noSuccess(result)
  assert.match(result.stderr, /public schema and supported, unambiguous connection options/)
  assert.doesNotMatch(result.stdout, /\[1\/6\]/)
})
test('rejects unhandled or duplicate URL options instead of silently selecting different connection semantics', { skip: !enabled }, () => {
  for (const options of ['options=-csearch_path%3Dother_schema', 'sslmode=require&sslmode=disable']) {
    const wrong = new URL(owner); wrong.search = options
    const result = run([], { DATABASE_URL: wrong.toString() })
    noSuccess(result)
    assert.match(result.stderr, /public schema and supported, unambiguous connection options/)
    assert.doesNotMatch(result.stdout, /\[1\/6\]/)
  }
})
test('rejects a Docker endpoint different from DATABASE_URL', { skip: !enabled }, () => {
  const wrong = new URL(owner); wrong.port = '65431'
  const result = run([], { DATABASE_URL: wrong.toString() })
  noSuccess(result)
  assert.match(result.stderr, /mismatched Docker database endpoint/)
  assert.doesNotMatch(result.stdout, /\[1\/6\]/)
})
test('preserves connection failures and never falls back to another executor or database', { skip: !enabled }, () => {
  const wrong = new URL(owner); wrong.password = 'STUVIN_declared_invalid_test_password'
  const backups = join(dir, 'wrong-password-backups')
  const result = run([], { DATABASE_URL: wrong.toString(), BACKUP_DIR: backups })
  noSuccess(result)
  assert.match(result.stderr, /Migration endpoint authentication failed/)
  assert.doesNotMatch(result.stdout, /\[2\/6\]|compose/)
  assert.doesNotMatch(result.stdout + result.stderr, /STUVIN_declared_invalid_test_password/)
  assert.equal(existsSync(backups), false)
})
test('stops before backup if an unfinished migration needs resolution', { skip: !enabled }, () => {
  const id = randomUUID()
  sql(`INSERT INTO _prisma_migrations(id,checksum,migration_name,started_at) VALUES ('${id}',repeat('0',64),'${failedMigration}',now());`)
  try {
    const result = run()
    noSuccess(result)
    assert.match(result.stderr, /unfinished migration requires explicit resolution/)
    assert.doesNotMatch(result.stdout, /\[2\/6\]/)
  } finally { sql(`DELETE FROM _prisma_migrations WHERE id='${id}' AND migration_name='${failedMigration}' AND finished_at IS NULL;`) }
  assert.equal(snapshot(), baseline)
})
test('rejects changed completed migration checksums before backup or deployment', { skip: !enabled }, () => {
  const checksum = sql(`SELECT checksum FROM _prisma_migrations WHERE migration_name='${migration121}';`)
  assert.match(checksum, /^[a-f0-9]{64}$/)
  sql(`UPDATE _prisma_migrations SET checksum=repeat('0',64) WHERE migration_name='${migration121}';`)
  try {
    const result = run()
    noSuccess(result)
    assert.match(result.stderr, /Applied migration checksum differs/)
    assert.doesNotMatch(result.stdout, /\[2\/6\]/)
  } finally { sql(`UPDATE _prisma_migrations SET checksum='${checksum}' WHERE migration_name='${migration121}' AND checksum=repeat('0',64);`) }
  assert.equal(snapshot(), baseline)
})
test('dry run performs no backup, RLS mutation or client generation', { skip: !enabled }, () => {
  const backups = join(dir, 'dry-run-backups')
  const require = createRequire(join(root, 'packages/db/package.json'))
  const clientEntry = require.resolve('@prisma/client')
  const generatedClient = require.resolve('.prisma/client/index', { paths: [dirname(clientEntry)] })
  const generatedAt = statSync(generatedClient).mtimeMs
  const result = run(['--dry-run'], { BACKUP_DIR: backups, MIN_DISK_GB: '999999999' })
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /migration dry run completed; no changes applied/)
  assert.equal(existsSync(backups), false)
  assert.equal(statSync(generatedClient).mtimeMs, generatedAt)
  assert.equal(snapshot(), baseline)
})
test('real backup disk-space failure prevents all deployment and bootstrap steps', { skip: !enabled }, () => {
  const backups = join(dir, 'failed-backups')
  const result = run([], { BACKUP_DIR: backups, MIN_DISK_GB: '999999999' })
  noSuccess(result)
  assert.match(result.stderr, /Insufficient backup disk space/)
  assert.doesNotMatch(result.stdout, /\[4\/6\]|\[5\/6\]|\[6\/6\]/)
  assert.deepEqual(readdirSync(backups), [])
  assert.equal(snapshot(), baseline)
})
test('pending destructive SQL is rejected using the selected database migration history', { skip: !enabled }, () => {
  const path = workspace('destructive')
  const pending = join(path, 'packages/db/prisma/migrations', `20991022000000_declared_destructive_${nonce}`)
  mkdirSync(pending)
  writeFileSync(join(pending, 'migration.sql'), 'DROP /* declared negative fixture */\nTABLE public.customer_profiles;\n')
  const result = run([], { BACKUP_DIR: join(dir, 'destructive-backups') }, path)
  noSuccess(result)
  assert.match(result.stderr, /Pending destructive SQL requires explicit review/)
  assert.doesNotMatch(result.stdout, /\[3\/6\]/)
  assert.equal(snapshot(), baseline)
})
test('real migration SQL failure stops before bootstrap and never retries elsewhere', { skip: !enabled }, () => {
  const path = workspace('sql-failure')
  const pending = join(path, 'packages/db/prisma/migrations', failedMigration)
  mkdirSync(pending)
  writeFileSync(join(pending, 'migration.sql'), 'SELECT 1/0;\n')
  try {
    const result = run([], { BACKUP_DIR: join(dir, 'sql-failure-backups') }, path)
    noSuccess(result)
    assert.match(result.stdout + result.stderr, /division by zero/)
    assert.doesNotMatch(result.stdout, /\[5\/6\]|\[6\/6\]|compose/)
    assert.equal(sql(`SELECT count(*) FROM _prisma_migrations WHERE migration_name='${failedMigration}' AND finished_at IS NULL AND rolled_back_at IS NULL;`), '1')
  } finally { sql(`DELETE FROM _prisma_migrations WHERE migration_name='${failedMigration}' AND checksum='${createHash('sha256').update('SELECT 1/0;\n').digest('hex')}' AND finished_at IS NULL;`) }
  assert.equal(snapshot(), baseline)
})
test('a real missing generate command cannot produce a successful completion message', { skip: !enabled }, () => {
  const path = workspace('generate-failure')
  const file = join(path, 'packages/db/package.json')
  const manifest = JSON.parse(readFileSync(file, 'utf8'))
  delete manifest.scripts['db:generate']
  writeFileSync(file, JSON.stringify(manifest))
  const result = run([], { BACKUP_DIR: join(dir, 'generate-failure-backups') }, path)
  noSuccess(result)
  assert.match(result.stdout, /\[6\/6\]/)
  assert.match(result.stdout + result.stderr, /db:generate/)
  assert.equal(snapshot(), baseline)
})
test('successful pipeline retains a checksummed real backup and unchanged business rows', { skip: !enabled }, () => {
  const backups = join(dir, 'successful-backups')
  const result = run([], { BACKUP_DIR: backups })
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /migration pipeline completed: backup verified, migrations applied, RLS checked and client generated/)
  const files = readdirSync(backups)
  const archives = files.filter(name => name.endsWith('.sql.gz'))
  assert.equal(archives.length, 1)
  assert.equal(files.length, 2)
  const bytes = readFileSync(join(backups, archives[0]))
  const checksum = readFileSync(join(backups, `${archives[0]}.sha256`), 'utf8').split(/\s/)[0]
  assert.equal(createHash('sha256').update(bytes).digest('hex'), checksum)
  assert.match(gunzipSync(bytes).toString(), /PostgreSQL database dump/)
  assert.equal(snapshot(), baseline)
})

test('applies a new tenant DDL migration, preserves its RLS and records the exact completed checksum', { skip: !enabled }, () => {
  const path = workspace('successful-pending-ddl')
  const migration = `20991023000000_pipeline_success_${nonce}`
  const table = `fixture_pipeline_${nonce}`
  const pending = join(path, 'packages/db/prisma/migrations', migration)
  mkdirSync(pending)
  const definition = `CREATE TABLE public.${table} (id text PRIMARY KEY, "organizationId" text NOT NULL REFERENCES public.organizations(id));
ALTER TABLE public.${table} ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.${table} FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON public.${table} FOR ALL TO stuvin_app
 USING ("organizationId"=NULLIF(current_setting('app.current_organization_id',true),''))
 WITH CHECK ("organizationId"=NULLIF(current_setting('app.current_organization_id',true),''));
GRANT SELECT,INSERT,UPDATE,DELETE ON public.${table} TO stuvin_app,stuvin_platform_admin;
INSERT INTO public.${table}(id,"organizationId") VALUES ('${nonce}','system');
`
  writeFileSync(join(pending, 'migration.sql'), definition)
  const checksum = createHash('sha256').update(definition).digest('hex')
  assert.equal(sql(`SELECT to_regclass('public.${table}') IS NULL;`), 't')
  const backups = join(dir, 'pending-ddl-backups')
  try {
    const result = run([], { BACKUP_DIR: backups }, path)
    assert.equal(result.status, 0, result.stderr)
    assert.match(result.stdout, /migration pipeline completed/)
    assert.equal(sql(`SELECT checksum FROM _prisma_migrations WHERE migration_name='${migration}' AND finished_at IS NOT NULL AND rolled_back_at IS NULL;`), checksum)
    assert.equal(sql(`SELECT count(*) FROM public.${table} WHERE id='${nonce}' AND "organizationId"='system';`), '1')
    assert.equal(sql(`SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='public.${table}'::regclass;`), 't')
    assert.equal(sql(`SELECT count(*) FROM pg_policy WHERE polrelid='public.${table}'::regclass AND polname='tenant_isolation' AND (SELECT oid FROM pg_roles WHERE rolname='stuvin_app')=ANY(polroles);`), '1')
    const [backup] = readdirSync(backups).filter(name => name.endsWith('.sql.gz'))
    assert.ok(backup)
    assert.doesNotMatch(gunzipSync(readFileSync(join(backups, backup))).toString(), new RegExp(`CREATE TABLE public\\.${table}\\b`))
  } finally {
    // This exact table and completed migration exist only because this case created them.
    sql(`BEGIN; DROP TABLE IF EXISTS public.${table}; DELETE FROM _prisma_migrations WHERE migration_name='${migration}' AND checksum='${checksum}'; COMMIT;`)
  }
  assert.equal(snapshot(), baseline)
})
