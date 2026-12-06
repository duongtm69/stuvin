/** Declared Stripe TEST fixtures only. No runtime payment authority is replaced. */
import { randomUUID } from 'node:crypto'
import { Prisma, PrismaClient, withTenantContext, type ProviderPriceMapping } from '@stuvin/db'
import { getStripeClient } from '../../src/stripe/stripe-client.ts'
import type Stripe from 'stripe'

export interface StripeCertificationAllocation {
  database: string; ownership: string; account: string; urls: [string, string, string]
}
const fail = (code: string): never => { throw new Error(`STUVIN_STRIPE_CERT_${code}`) }
const allowedParameters = new Set(['schema', 'connection_limit', 'pool_timeout', 'connect_timeout'])
export function readStripeCertificationAllocation(env: NodeJS.ProcessEnv): StripeCertificationAllocation {
  if (env.RUN_LIVE_STRIPE_CERTIFICATION !== 'true' || env.TEST_USE_APP_ROLE !== 'true') return fail('EXPLICIT_ALLOCATION_REQUIRED')
  const database = env.STUVIN_STRIPE_CERT_DATABASE ?? '', ownership = env.STUVIN_STRIPE_CERT_OWNERSHIP ?? '', account = env.STUVIN_STRIPE_CERT_ACCOUNT ?? ''
  if (!/^stuvin_web_gate_stripe_certification_[a-z0-9_]+$/.test(database)
    || !ownership.startsWith('STUVIN isolated Stripe certification ') || ownership.length > 300
    || !/^acct_[A-Za-z0-9]+$/.test(account)) return fail('ALLOCATION_INVALID')
  const key = env.STRIPE_SECRET_KEY ?? ''
  if (!/^(sk_test_|rk_test_)/.test(key) || /placeholder|test_secret/i.test(key)) return fail('TEST_KEY_REQUIRED')
  let urls: URL[]
  try { urls = ['DATABASE_URL', 'APP_DATABASE_URL', 'PLATFORM_DATABASE_URL'].map(name => new URL(env[name] ?? '')) }
  catch { return fail('URL_INVALID') }
  const roles = ['stuvin', 'stuvin_app', 'stuvin_platform_admin']
  if (!urls.every((url, index) => ['postgres:', 'postgresql:'].includes(url.protocol)
    && ['localhost', '127.0.0.1'].includes(url.hostname) && url.port === '5434' && !url.hash
    && url.username === roles[index] && url.pathname === `/${database}` && url.host === urls[0]!.host
    && [...url.searchParams.keys()].every(name => allowedParameters.has(name) && url.searchParams.getAll(name).length === 1)
    && (!url.searchParams.has('schema') || url.searchParams.get('schema') === 'public'))) return fail('URL_BOUNDARY_INVALID')
  // Only the owner fixture connection is single-session, for its lifetime advisory lock.
  // Runtime app/platform URL pool limits and transaction deadlines are preserved.
  urls[0]!.searchParams.set('connection_limit', '1')
  return { database, ownership, account, urls: urls.map(url => url.toString()) as [string, string, string] }
}
export function assertStripeCertificationRequestOptions(options: Record<string, unknown>) {
  if (['apiKey', 'stripeAccount', 'stripeContext', 'host', 'port', 'protocol', 'headers', 'additionalHeaders'].some(key => options[key] !== undefined)) fail('REQUEST_ACCOUNT_OVERRIDE_FORBIDDEN')
}
export function assertStripeCertificationAccount(actual: { id: string; country?: string | null; default_currency?: string | null }, approvedId: string, profile?: { country: string; currency: string }) {
  if (actual.id !== approvedId) fail('APPROVED_TEST_ACCOUNT_MISMATCH')
  if (profile && (actual.country !== profile.country || actual.default_currency !== profile.currency)) fail('APPROVED_ACCOUNT_PROFILE_MISMATCH')
}

type JsonRecord = Record<string, unknown>
type ApiMethod = (...args: unknown[]) => Promise<JsonRecord>
type Intent = { path: string; args: unknown[]; run: ApiMethod; state: 'pending' | 'resolved'; id?: string }
type RemoteObject = { path: string; id: string }
export interface RemoteDisposition { resource: string; id: string; disposition: 'deleted' | 'already_absent' | 'cancelled' | 'archived' | 'retained_test_history' | 'expires' | 'unresolved' }
const object = (value: unknown): JsonRecord => value && typeof value === 'object' && !Array.isArray(value) ? value as JsonRecord : {}
const idOf = (value: unknown) => typeof value === 'string' ? value : typeof object(value).id === 'string' ? object(value).id as string : ''
const metadataKey = 'stuvinCertificationRun'

/** Registry starts before requests, so response-loss cleanup can replay the same creation key. */
export class StripeCertificationRemoteRegistry {
  private readonly intents: Intent[] = []
  private readonly objects = new Map<string, RemoteObject>()
  private readonly restore: Array<() => void> = []
  readonly dispositions: RemoteDisposition[] = []
  constructor(private readonly stripe: Stripe, private readonly runId: string, private readonly account: string, private readonly assertAllocation: () => Promise<void>) {}
  private resource(path: string): JsonRecord {
    return path.split('.').reduce<JsonRecord>((node, key) => object(node[key]), this.stripe as unknown as JsonRecord)
  }
  private remember(path: string, result: JsonRecord) {
    const id = idOf(result)
    if (!id) return fail('REMOTE_OBJECT_ID_MISSING')
    this.objects.set(id, { path, id })
    if (path === 'subscriptions') {
      const invoice = idOf(result.latest_invoice)
      if (invoice) this.objects.set(invoice, { path: 'invoices', id: invoice })
    }
    return id
  }
  private async ownedCustomer(id: string) {
    if (!this.objects.has(id) || this.objects.get(id)?.path !== 'customers') return fail('FOREIGN_REMOTE_CUSTOMER')
    const customer = await this.stripe.customers.retrieve(id)
    if (customer.deleted) return
    if (customer.metadata[metadataKey] !== this.runId) return fail('REMOTE_OWNERSHIP_CHANGED')
  }
  install() {
    for (const path of ['customers', 'products', 'prices', 'subscriptions', 'invoices', 'invoiceItems', 'testHelpers.testClocks', 'billingPortal.sessions']) {
      const resource = this.resource(path), original = resource.create as ApiMethod
      if (typeof original !== 'function') return fail('SDK_CREATE_MISSING')
      const run: ApiMethod = (...args) => Reflect.apply(original, resource, args) as Promise<JsonRecord>
      const wrapped: ApiMethod = async (...supplied) => {
        await this.assertAllocation()
        const params = { ...object(supplied[0]) }, options = { ...object(supplied[1]) }
        assertStripeCertificationRequestOptions(params)
        assertStripeCertificationRequestOptions(options)
        if (path === 'testHelpers.testClocks') params.name = `STUVIN ${this.runId}`
        else if (path !== 'billingPortal.sessions') params.metadata = { ...object(params.metadata), [metadataKey]: this.runId }
        if (params.customer) await this.ownedCustomer(idOf(params.customer))
        if (path === 'prices' && !this.objects.has(idOf(params.product))) return fail('FOREIGN_REMOTE_PRODUCT')
        if (path === 'invoiceItems' && params.invoice && !this.objects.has(idOf(params.invoice))) return fail('FOREIGN_REMOTE_INVOICE')
        options.idempotencyKey ??= `STUVIN:${this.runId}:${this.intents.length}`
        const args = [params, options], intent: Intent = { path, args, run, state: 'pending' }
        this.intents.push(intent)
        const result = await run(...args)
        intent.id = this.remember(path, result); intent.state = 'resolved'
        return result
      }
      resource.create = wrapped
      this.restore.push(() => { resource.create = original })
    }
    // Do not allow an accidental fixture request to mutate an unrelated account object.
    for (const [path, methods] of [['subscriptions', ['update', 'cancel']], ['invoices', ['pay', 'finalizeInvoice', 'voidInvoice']], ['testHelpers.testClocks', ['advance']]] as const) {
      const resource = this.resource(path)
      for (const method of methods) {
        const original = resource[method] as ApiMethod
        resource[method] = async (...args: unknown[]) => {
          await this.assertAllocation()
          assertStripeCertificationRequestOptions(object(args[1]))
          assertStripeCertificationRequestOptions(object(args[2]))
          if (this.objects.get(idOf(args[0]))?.path !== path) return fail('FOREIGN_REMOTE_MUTATION')
          return Reflect.apply(original, resource, args) as Promise<JsonRecord>
        }
        this.restore.push(() => { resource[method] = original })
      }
    }
  }
  createdIds(path: string) { return [...this.objects.values()].filter(row => row.path === path).map(row => row.id) }
  unresolvedCreates() { return this.intents.filter(row => row.state === 'pending').map(row => ({ resource: row.path, idempotencyKey: object(row.args[1]).idempotencyKey })) }
  async cleanup() {
    this.restore.splice(0).reverse().forEach(restore => restore())
    await this.assertAllocation()
    const account = await this.stripe.accounts.retrieve()
    if (account.id !== this.account) return fail('ACCOUNT_CHANGED_DURING_CLEANUP')
    const errors: unknown[] = []
    for (const intent of this.intents.filter(row => row.state === 'pending')) {
      try { const result = await intent.run(...intent.args); intent.id = this.remember(intent.path, result); intent.state = 'resolved' }
      catch { errors.push(new Error(`STUVIN_STRIPE_CERT_UNKNOWN_CREATE:${intent.path}`)) }
    }
    // Some Stripe test objects are historical records: explicitly archive/retain them,
    // rather than claiming that an account has returned to an empty remote baseline.
    for (const path of ['subscriptions', 'invoices', 'prices', 'products', 'customers', 'testHelpers.testClocks', 'invoiceItems', 'billingPortal.sessions']) {
      for (const item of [...this.objects.values()].filter(row => row.path === path)) {
        try {
          let disposition: RemoteDisposition['disposition']
          if (path === 'subscriptions') {
            const row = await this.stripe.subscriptions.retrieve(item.id)
            if (row.metadata[metadataKey] !== this.runId || !this.objects.has(idOf(row.customer))) fail('REMOTE_OWNERSHIP_CHANGED')
            if (row.status !== 'canceled') await this.stripe.subscriptions.cancel(item.id)
            disposition = 'cancelled'
          } else if (path === 'invoices') {
            const row = await this.stripe.invoices.retrieve(item.id)
            await this.ownedCustomer(idOf(row.customer))
            if (row.status === 'open') await this.stripe.invoices.voidInvoice(item.id)
            disposition = 'retained_test_history'
          } else if (path === 'prices') {
            const row = await this.stripe.prices.retrieve(item.id)
            if (row.metadata[metadataKey] !== this.runId) fail('REMOTE_OWNERSHIP_CHANGED')
            await this.stripe.prices.update(item.id, { active: false }); disposition = 'archived'
          } else if (path === 'products') {
            const row = await this.stripe.products.retrieve(item.id)
            if (row.deleted) { disposition = 'deleted' }
            else { if (row.metadata[metadataKey] !== this.runId) fail('REMOTE_OWNERSHIP_CHANGED'); await this.stripe.products.update(item.id, { active: false }); disposition = 'archived' }
          } else if (path === 'customers') {
            await this.ownedCustomer(item.id)
            await this.stripe.customers.del(item.id); disposition = 'deleted'
          } else if (path === 'testHelpers.testClocks') {
            const row = await this.stripe.testHelpers.testClocks.retrieve(item.id)
            if (row.name !== `STUVIN ${this.runId}`) fail('REMOTE_OWNERSHIP_CHANGED')
            await this.stripe.testHelpers.testClocks.del(item.id); disposition = 'deleted'
          } else disposition = path === 'billingPortal.sessions' ? 'expires' : 'retained_test_history'
          this.dispositions.push({ resource: path, id: item.id, disposition })
        } catch (error) {
          if (object(error).code === 'resource_missing') {
            this.dispositions.push({ resource: path, id: item.id, disposition: 'already_absent' })
            continue
          }
          this.dispositions.push({ resource: path, id: item.id, disposition: 'unresolved' })
          errors.push(error instanceof Error ? new Error(`STUVIN_STRIPE_CERT_REMOTE_CLEANUP:${path}:${item.id}`) : error)
        }
      }
    }
    if (errors.length) throw new AggregateError(errors, 'STUVIN_STRIPE_CERT_REMOTE_CLEANUP_INCOMPLETE')
  }
}

type Hash = { count: number; hash: string }
type Table = { name: string; tenant: boolean }
const equal = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right)
const quoted = (name: string) => /^[a-z0-9_]+$/.test(name) ? Prisma.raw(`public."${name}"`) : fail('TABLE_NAME_INVALID')

export function createStripeCertificationFixture(expectedProfile?: { country: string; currency: string }) {
  const runId = randomUUID().replaceAll('-', ''), prefix = `stripe_cert_${runId}`
  const organizations = new Set<string>(), baseline = new Map<string, Hash>()
  const allocatedIds = new Set<string>()
  const events = new Map<string, string>()
  let sequence = 0, allocation: StripeCertificationAllocation | undefined, ownerPid = 0, opened = false
  let owner: PrismaClient | undefined, app: PrismaClient | undefined, platform: PrismaClient | undefined
  let stripe: Stripe | undefined, remote: StripeCertificationRemoteRegistry | undefined, tables: Table[] = [], priceRows: ProviderPriceMapping[] = []
  async function identity(client: PrismaClient, expectedRole: string) {
    const [row] = await client.$queryRaw<Array<{ database: string; role: string; ownership: string | null; pid: number; super: boolean; bypass: boolean }>>`
      SELECT current_database() AS database,current_user AS role,shobj_description(d.oid,'pg_database') AS ownership,
       pg_backend_pid() AS pid,r.rolsuper AS super,r.rolbypassrls AS bypass
      FROM pg_database d JOIN pg_roles r ON r.rolname=current_user WHERE d.datname=current_database()`
    if (!allocation || !row || row.database !== allocation.database || row.ownership !== allocation.ownership || row.role !== expectedRole) return fail('PHYSICAL_IDENTITY_MISMATCH')
    if (expectedRole === 'stuvin_app' && (row.super || row.bypass)) return fail('APP_BYPASS_FORBIDDEN')
    if (expectedRole === 'stuvin_platform_admin' && (row.super || !row.bypass)) return fail('PLATFORM_ROLE_MISMATCH')
    return row
  }
  async function assertAllocation() {
    if (!opened || !owner) return fail('FIXTURE_NOT_OPEN')
    if ((await identity(owner, 'stuvin')).pid !== ownerPid) return fail('OWNER_LOCK_SESSION_CHANGED')
    const [row] = await owner.$queryRaw<Array<{ held: boolean }>>`WITH k AS (SELECT hashtextextended('STUVIN-stripe-certification-fixture',0) AS value)
      SELECT EXISTS(SELECT 1 FROM pg_locks l CROSS JOIN k WHERE l.locktype='advisory' AND l.pid=pg_backend_pid()
       AND l.granted AND l.mode='ExclusiveLock' AND l.objsubid=1
       AND l.classid=((k.value>>32)&4294967295)::oid AND l.objid=(k.value&4294967295)::oid) AS held`
    if (!row?.held) return fail('OWNER_ALLOCATION_LOCK_LOST')
  }
  async function census(tx: Prisma.TransactionClient, filter: (table: Table) => Prisma.Sql = () => Prisma.sql`TRUE`) {
    if (!tables.length) return fail('CENSUS_TABLES_MISSING')
    const rows = await tx.$queryRaw<Array<Hash & { name: string }>>(Prisma.join(tables.map(table => Prisma.sql`SELECT ${table.name}::text AS name,count(*)::int AS count,md5(COALESCE(string_agg(h,'' ORDER BY h),'')) AS hash
      FROM (SELECT md5(to_jsonb(t)::text) AS h FROM ${quoted(table.name)} t WHERE ${filter(table)}) rows`), ' UNION ALL '))
    if (rows.length !== tables.length) return fail('CENSUS_MISSING')
    return new Map(rows.map(({ name, count, hash }) => [name, { count, hash }]))
  }
  async function cleanupLocal() {
    if (!opened || !owner) return
    await assertAllocation()
    const orgs = [...organizations], ids = orgs.length ? Prisma.join(orgs) : Prisma.sql`NULL`
    await owner.$transaction(async tx => {
      await tx.$executeRaw`SET LOCAL lock_timeout='5s'`
      await tx.$executeRaw`LOCK TABLE public.provider_price_mappings IN SHARE ROW EXCLUSIVE MODE`
      const subscriptions = await tx.platformSubscription.findMany({ where: { organizationId: { in: orgs } }, select: { id: true } })
      const invoices = await tx.platformInvoice.findMany({ where: { organizationId: { in: orgs } }, select: { id: true } })
      const subIds = subscriptions.length ? Prisma.join(subscriptions.map(row => row.id)) : Prisma.sql`NULL`
      const invoiceIds = invoices.length ? Prisma.join(invoices.map(row => row.id)) : Prisma.sql`NULL`
      const declaredNullEvent = events.size ? Prisma.sql`t."organizationId" IS NULL AND t.provider='STRIPE' AND (${Prisma.join([...events].map(([id, org]) => Prisma.sql`(t."providerEventId"=${id} AND t."rawPayload"#>>'{data,object,metadata,organizationId}'=${org})`), ' OR ')})` : Prisma.sql`FALSE`
      // Before any deletion, reject changes outside the exact declared fixture lineage.
      const outsideRows = await census(tx, table => {
        let outside = Prisma.sql`TRUE`
        if (orgs.length && table.name === 'organizations') outside = Prisma.sql`t.id NOT IN (${ids})`
        else if (table.name === 'platform_payment_events') outside = Prisma.sql`NOT(COALESCE(t."organizationId" IN (${ids}),false) OR COALESCE(${declaredNullEvent},false))`
        else if (orgs.length && table.tenant) outside = Prisma.sql`t."organizationId" IS NULL OR t."organizationId" NOT IN (${ids})`
        else if (orgs.length && table.name === 'provider_customer_mappings') outside = Prisma.sql`NOT(t.domain='PLATFORM' AND t."entityId" IN (${ids}))`
        else if (subscriptions.length && table.name === 'provider_subscription_mappings') outside = Prisma.sql`t."subscriptionId" NOT IN (${subIds})`
        else if (invoices.length && table.name === 'platform_invoice_lines') outside = Prisma.sql`t."platformInvoiceId" NOT IN (${invoiceIds})`
        return outside
      })
      for (const table of tables) {
        if (table.name !== 'provider_price_mappings' && !equal(outsideRows.get(table.name), baseline.get(table.name))) return fail(`OUTSIDE_NAMESPACE_CHANGED:${table.name}`)
      }
      const currentPrices = await tx.providerPriceMapping.findMany({ where: { provider: 'STRIPE', planTier: 'PROFESSIONAL', billingCycle: 'MONTHLY', currency: 'AUD' }, orderBy: { id: 'asc' } })
      const original = new Map(priceRows.map(row => [row.id, row])), createdPrices = new Set(remote?.createdIds('prices') ?? [])
      for (const row of currentPrices) {
        const before = original.get(row.id)
        if (before) {
          const { isActive: _active, updatedAt: _updated, ...rest } = row
          const { isActive: _oldActive, updatedAt: _oldUpdated, ...oldRest } = before
          if (!equal(rest, oldRest) || (!before.isActive && row.isActive)) return fail('PRICE_BASELINE_CHANGED')
        } else if (!createdPrices.has(row.externalPriceId)) return fail('FOREIGN_PRICE_MAPPING')
      }
      if (priceRows.some(row => !currentPrices.some(now => now.id === row.id))) return fail('PRICE_BASELINE_ROW_MISSING')
      await tx.providerPriceMapping.deleteMany({ where: { provider: 'STRIPE', externalPriceId: { in: [...createdPrices] } } })
      for (const row of priceRows) if (!equal(currentPrices.find(current => current.id === row.id), row)) await tx.providerPriceMapping.update({ where: { id: row.id }, data: { ...row } })
      const tenantTables = tables.filter(table => table.tenant)
      const counts = tenantTables.length ? await tx.$queryRaw<Array<{ name: string; count: number }>>(Prisma.join(tenantTables.map(table => Prisma.sql`SELECT ${table.name}::text AS name,count(*)::int AS count FROM ${quoted(table.name)} WHERE "organizationId" IN (${ids})`), ' UNION ALL ')) : []
      const populated = counts.filter(row => row.count > 0).map(row => row.name)
      const foreignKeys = await tx.$queryRaw<Array<{ child: string; parent: string }>>`SELECT c.relname AS child,p.relname AS parent FROM pg_constraint f JOIN pg_class c ON c.oid=f.conrelid JOIN pg_class p ON p.oid=f.confrelid WHERE f.contype='f' AND c.relnamespace='public'::regnamespace AND p.relnamespace='public'::regnamespace`
      const remaining = new Set(populated), ordered: string[] = []
      while (remaining.size) {
        const next = [...remaining].find(parent => !foreignKeys.some(link => link.parent === parent && link.child !== parent && remaining.has(link.child)))
        if (!next) return fail('FIXTURE_FK_CYCLE_REQUIRES_REVIEW')
        ordered.push(next); remaining.delete(next)
      }
      // Owner-only cleanup is restricted to this allocated clone, in one transaction.
      // USER triggers are restored before commit; no role/session bypass is introduced.
      const triggerTables = [...new Set([...ordered, ...(events.size ? ['platform_payment_events'] : []), 'organizations', 'provider_customer_mappings', 'provider_subscription_mappings', 'platform_invoice_lines'])]
      const unusualTriggers = await tx.$queryRaw<Array<{ name: string }>>`SELECT t.tgname AS name FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid WHERE c.relnamespace='public'::regnamespace
       AND c.relname IN (${Prisma.join(triggerTables)}) AND NOT t.tgisinternal AND t.tgenabled<>'O'`
      if (unusualTriggers.length) return fail('TRIGGER_STATE_REQUIRES_REVIEW')
      for (const name of triggerTables) await tx.$executeRaw(Prisma.sql`ALTER TABLE ${quoted(name)} DISABLE TRIGGER USER`)
      if (events.size) await tx.$executeRaw(Prisma.sql`DELETE FROM public.platform_payment_events t WHERE ${declaredNullEvent}`)
      await tx.providerCustomerMapping.deleteMany({ where: { domain: 'PLATFORM', entityId: { in: orgs } } })
      for (const name of ordered) await tx.$executeRaw(Prisma.sql`DELETE FROM ${quoted(name)} WHERE "organizationId" IN (${ids})`)
      await tx.organization.deleteMany({ where: { id: { in: orgs } } })
      for (const name of triggerTables.reverse()) await tx.$executeRaw(Prisma.sql`ALTER TABLE ${quoted(name)} ENABLE TRIGGER USER`)
      const restored = await census(tx)
      for (const table of tables) if (!equal(restored.get(table.name), baseline.get(table.name))) return fail(`BASELINE_NOT_RESTORED:${table.name}`)
    })
  }
  return {
    id(label: string) {
      if (!/^[a-z0-9_]+$/.test(label)) return fail('LABEL_INVALID')
      const id = label.startsWith('evt_') ? `${label}_${prefix}_${sequence++}` : `${prefix}_${label}_${sequence++}`
      allocatedIds.add(id); return id
    },
    organizationId(label: string) { const id = this.id(label); organizations.add(id); return id },
    get owner() { return opened && owner ? owner : fail('FIXTURE_NOT_OPEN') },
    get platform() { return opened && platform ? platform : fail('FIXTURE_NOT_OPEN') },
    get stripe() { return opened && stripe ? stripe : fail('FIXTURE_NOT_OPEN') },
    assertAllocation,
    async declaredEvent<T>(event: Stripe.Event, process: (event: Stripe.Event) => Promise<T>): Promise<T> {
      await assertAllocation()
      const org = object(object(event.data).object).metadata
      const organizationId = object(org).organizationId
      if (typeof organizationId !== 'string' || !organizations.has(organizationId) || !event.id.startsWith('evt_') || !allocatedIds.has(event.id)) return fail('FOREIGN_DECLARED_EVENT')
      if (events.has(event.id) && events.get(event.id) !== organizationId) return fail('EVENT_BINDING_CHANGED')
      events.set(event.id, organizationId)
      return process(event)
    },
    async app<T>(organizationId: string, run: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
      if (!opened || !app || !organizations.has(organizationId)) return fail('FOREIGN_APP_CONTEXT')
      await assertAllocation()
      return withTenantContext(organizationId, run, app)
    },
    async open() {
      if (owner || app || platform || opened) return fail('FIXTURE_ALREADY_OPENED')
      allocation = readStripeCertificationAllocation(process.env)
      ;[owner, app, platform] = allocation.urls.map(url => new PrismaClient({ datasourceUrl: url }))
      const identityOwner = await identity(owner!, 'stuvin'); ownerPid = identityOwner.pid
      const [lock] = await owner!.$queryRaw<Array<{ locked: boolean }>>`SELECT pg_try_advisory_lock(hashtextextended('STUVIN-stripe-certification-fixture',0)) AS locked`
      if (!lock?.locked) return fail('ALLOCATION_ALREADY_IN_USE')
      const identities = [identityOwner, await identity(app!, 'stuvin_app'), await identity(platform!, 'stuvin_platform_admin')]
      const others = await owner!.$queryRaw<Array<{ count: number }>>`SELECT count(*)::int AS count FROM pg_stat_activity WHERE datname=current_database() AND pid NOT IN (${Prisma.join(identities.map(row => row.pid))})`
      if (others[0]?.count) return fail('ALLOCATION_NOT_EXCLUSIVE')
      tables = await owner!.$queryRaw<Table[]>`SELECT c.relname AS name,EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='organizationId' AND NOT a.attisdropped) AS tenant FROM pg_class c WHERE c.relnamespace='public'::regnamespace AND c.relkind='r' ORDER BY c.relname`
      if (!tables.some(table => table.name === 'provider_price_mappings')) return fail('SCHEMA_NOT_READY')
      for (const [name, row] of await census(owner!)) baseline.set(name, row)
      priceRows = await owner!.providerPriceMapping.findMany({ where: { provider: 'STRIPE', planTier: 'PROFESSIONAL', billingCycle: 'MONTHLY', currency: 'AUD' }, orderBy: { id: 'asc' } })
      // Physical allocation/roles are verified before the first provider request.
      stripe = getStripeClient()
      const account = await stripe.accounts.retrieve()
      assertStripeCertificationAccount(account, allocation.account, expectedProfile)
      opened = true; remote = new StripeCertificationRemoteRegistry(stripe, runId, allocation.account, assertAllocation); remote.install()
      console.log(JSON.stringify({ phase: 'stripe-certification-allocation', runId, database: allocation.database,
        roles: identities.map(({ role, super: superuser, bypass }) => ({ role, superuser, bypass })), approvedAccount: account.id,
        baselineTables: tables.length, sourceDatabaseConnected: false, leastPrivilegeCertified: false }))
    },
    async cleanup() {
      if (!owner && !app && !platform) return
      const errors: unknown[] = []
      let localBaselineRestored = false
      try {
        try { if (remote) await remote.cleanup() } catch (error) { errors.push(error) }
        // Preserve local evidence when a provider create/cleanup remains unresolved.
        if (!errors.length) try { await cleanupLocal(); localBaselineRestored = opened } catch (error) { errors.push(error) }
      } finally {
        const closed = await Promise.allSettled([owner?.$disconnect(), app?.$disconnect(), platform?.$disconnect()])
        for (const result of closed) if (result.status === 'rejected') errors.push(new Error('STUVIN_STRIPE_CERT_CLIENT_DISCONNECT_FAILED'))
        opened = false
        console.log(JSON.stringify({ phase: 'stripe-certification-cleanup', runId, localBaselineRestored,
          remoteBaselineRestored: false, clientsDisconnected: closed.every(row => row.status === 'fulfilled'),
          remoteDispositions: remote?.dispositions ?? [], unresolvedCreates: remote?.unresolvedCreates() ?? [], unresolved: errors.length }))
      }
      if (errors.length) throw new AggregateError(errors, 'STUVIN_STRIPE_CERT_CLEANUP_INCOMPLETE')
    },
  }
}
