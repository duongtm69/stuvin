/** Actual app role/RLS and live database sessions. Authority objects are trusted server-context fixtures, not HTTP authentication proof. */
import { afterAll, afterEach, beforeAll, describe, expect } from 'vitest'
import { createNetworkPassFixture, networkC1Selected } from './helpers/network-pass-fixture'

describe.skipIf(!networkC1Selected)('Network C1 issuer, consent and durable commands — allocated schema134 PostgreSQL only', () => {
  const f = createNetworkPassFixture(), { it } = f
  beforeAll(() => f.afterPending(f.setup), 30000)
  afterEach(f.drain)
  afterAll(f.cleanup, 30000)
  async function created() { return f.service.create(f.authorities[0]!, f.createInput()) }
  async function invited() {
    const pass = await created(), preview = await f.service.previewTerms(f.authorities[0]!, pass.passId, f.organizationIds[1]!)
    return f.service.invite(f.authorities[0]!, pass.passId, { commandKey: f.key(), confirmed: true,
      partnerOrganizationId: f.organizationIds[1], expectedVersion: 0, termsHash: preview.hash })
  }
  function decision(agreement: Awaited<ReturnType<typeof invited>>, operation = 'ACCEPT') {
    return { commandKey: f.key(), confirmed: true, operation, expectedVersion: agreement.version,
      termsHash: agreement.termsHash, ...(operation === 'ACCEPT' ? {} : { reason: 'STUVIN fixture decision' }) }
  }

  it('records server-controlled issuer/provenance with one immutable command, audit and outbox', async () => {
    const result = await created(), pass = await f.owner.networkMembershipPass.findUniqueOrThrow({ where: { id: result.passId } })
    expect(pass).toMatchObject({ issuerOrganizationId: f.organizationIds[0], issuerState: 'RECORDED', issuerRecordedById: f.userIds[0], version: 1 })
    expect(pass.issuerRecordedAt).toBeInstanceOf(Date)
    expect(await f.owner.networkPassCommand.count({ where: { passId: pass.id } })).toBe(1)
    expect(await f.owner.auditLogBusiness.count({ where: { organizationId: f.organizationIds[0], entityId: pass.id } })).toBe(1)
    expect(await f.owner.outboxEvent.count({ where: { idempotencyKey: `network-pass-command:${result.commandId}` } })).toBe(1)
    expect(result.checkoutAvailable).toBe(false)
  })
  it('replays two concurrent identical create requests once, including a lost response retry', async () => {
    const input = f.createInput(), results = await Promise.all([f.service.create(f.authorities[0]!, input), f.service.create(f.authorities[0]!, input)])
    expect(new Set(results.map(row => row.passId)).size).toBe(1)
    expect(results.filter(row => row.replayed)).toHaveLength(1)
    const replay = await f.service.create(f.authorities[0]!, input)
    expect(replay).toMatchObject({ commandId: results[0]!.commandId, replayed: true })
    expect(await f.owner.networkPassCommand.count({ where: { passId: replay.passId } })).toBe(1)
  })
  it('rejects changed create intent or another actor reusing a tenant command key', async () => {
    const input = f.createInput(); await f.service.create(f.authorities[0]!, input)
    await expect(f.service.create(f.authorities[0]!, { ...input, price: '200000' })).rejects.toMatchObject({ code: 'NETWORK_PASS_COMMAND_CONFLICT' })
    await expect(f.service.create({ ...f.authorities[1]!, organizationId: f.organizationIds[0]! }, input)).rejects.toMatchObject({ code: 'NETWORK_PASS_COMMAND_CONFLICT' })
  })
  it('rejects a client-chosen issuer and currency precision outside the current money policy', async () => {
    expect(() => f.service.create(f.authorities[0]!, f.createInput({ issuerOrganizationId: f.organizationIds[1] }))).toThrow()
    expect(() => f.service.create(f.authorities[0]!, f.createInput({ price: '1.5' }))).toThrow()
    expect(() => f.service.create(f.authorities[0]!, f.createInput({ currency: 'USD', price: '1.001' }))).toThrow()
  })
  it('rejects a non-finite catalog amount even through raw app SQL', async () => {
    const createdPass = await created(), pass = await f.owner.networkMembershipPass.findUniqueOrThrow({ where: { id: createdPass.passId } })
    await expect(f.transaction(0, repository => repository.tx.$executeRaw`INSERT INTO public.network_membership_passes
      (id,"networkId",name,price,currency,"validDays",status,"createdAt","updatedAt")
      VALUES (${f.key()},${pass.networkId},'STUVIN non-finite fixture','NaN'::numeric,'VND',30,'ACTIVE',now(),now())`, true))
      .rejects.toThrow('NETWORK_PASS_DEFINITION_INVALID')
  })
  it('does not permit raw app updates to issuer, network, price or immutable commands', async () => {
    const pass = await created()
    await expect(f.transaction(0, r => r.tx.$executeRaw`UPDATE public.network_membership_passes SET "issuerOrganizationId"=${f.organizationIds[1]} WHERE id=${pass.passId}`, true)).rejects.toThrow()
    await expect(f.transaction(0, r => r.tx.$executeRaw`UPDATE public.network_membership_passes SET price=0 WHERE id=${pass.passId}`, true)).rejects.toThrow()
    await expect(f.transaction(0, r => r.tx.$executeRaw`DELETE FROM public.network_pass_commands WHERE id=${pass.commandId}`, true)).rejects.toThrow()
    await expect(f.transaction(0, r => r.tx.$executeRaw`UPDATE public.network_pass_commands SET result='{}'::jsonb WHERE id=${pass.commandId}`, true)).rejects.toThrow()
    expect((await f.owner.networkMembershipPass.findUniqueOrThrow({ where: { id: pass.passId } })).issuerOrganizationId).toBe(f.organizationIds[0])
  })
  it('preserves unknown legacy issuer and existing holders without promoting member ACTIVE into consent', async () => {
    const legacy = await f.owner.networkMembershipPass.findUniqueOrThrow({ where: { id: f.legacyPassId } })
    expect(legacy).toMatchObject({ issuerOrganizationId: null, issuerState: 'LEGACY_REVIEW' })
    expect((await f.service.list(f.authorities[1]!)).some(pass => pass.id === legacy.id)).toBe(false)
    await expect(f.service.previewTerms(f.authorities[0]!, legacy.id, f.organizationIds[1]!)).rejects.toMatchObject({ code: 'NETWORK_PASS_ISSUER_REVIEW_REQUIRED' })
    expect(await f.owner.networkPassAgreement.count({ where: { passId: legacy.id } })).toBe(0)
    expect(await f.owner.customerNetworkPassHolder.count({ where: { passId: legacy.id } })).toBe(1)
  })
  it('shows the invitation only to its issuer and exact partner; outsiders cannot read the pass or journal', async () => {
    const invitation = await invited()
    expect((await f.service.list(f.authorities[1]!)).some(pass => pass.id === invitation.passId)).toBe(true)
    expect((await f.service.list(f.authorities[2]!)).some(pass => pass.id === invitation.passId)).toBe(false)
    await expect(f.service.get(f.authorities[2]!, invitation.passId)).rejects.toMatchObject({ status: 404 })
    expect(await f.transaction(2, r => r.tx.networkPassAgreement.count({ where: { passId: invitation.passId } }))).toBe(0)
    expect(await f.transaction(2, r => r.tx.networkPassCommand.count({ where: { passId: invitation.passId } }))).toBe(0)
  })
  it('forbids issuer acceptance on behalf of the receiving partner', async () => {
    const invitation = await invited()
    await expect(f.service.decide(f.authorities[0]!, invitation.passId, invitation.agreementId!, decision(invitation))).rejects.toMatchObject({ code: 'NETWORK_PASS_PARTNER_REQUIRED', status: 403 })
    expect((await f.owner.networkPassAgreement.findUniqueOrThrow({ where: { id: invitation.agreementId! } })).status).toBe('INVITED')
  })
  it('accepts by the current partner, preserving the exact terms and a replayable command result', async () => {
    const invitation = await invited(), input = decision(invitation)
    const accepted = await f.service.decide(f.authorities[1]!, invitation.passId, invitation.agreementId!, input)
    expect(accepted).toMatchObject({ status: 'ACCEPTED', version: 2, termsHash: invitation.termsHash })
    expect(await f.service.decide(f.authorities[1]!, invitation.passId, invitation.agreementId!, input)).toMatchObject({ commandId: accepted.commandId, replayed: true })
    expect((await f.service.commandStatus(f.authorities[1]!, input.commandKey)).commandId).toBe(accepted.commandId)
    expect(await f.owner.networkPassCommand.count({ where: { agreementId: invitation.agreementId } })).toBe(2)
  })
  it('rejects stale versions, wrong term digests and changed decision keys without side effects', async () => {
    const invitation = await invited(), input = decision(invitation)
    await expect(f.service.decide(f.authorities[1]!, invitation.passId, invitation.agreementId!, { ...input, expectedVersion: 8 })).rejects.toMatchObject({ code: 'NETWORK_PASS_VERSION_CONFLICT' })
    await expect(f.service.decide(f.authorities[1]!, invitation.passId, invitation.agreementId!, { ...input, termsHash: 'f'.repeat(64) })).rejects.toMatchObject({ code: 'NETWORK_PASS_TERMS_CONFLICT' })
    await f.service.decide(f.authorities[1]!, invitation.passId, invitation.agreementId!, input)
    await expect(f.service.decide(f.authorities[1]!, invitation.passId, invitation.agreementId!, { ...input, operation: 'DECLINE', reason: 'STUVIN changed intent' })).rejects.toMatchObject({ code: 'NETWORK_PASS_COMMAND_CONFLICT' })
  })
  it('supports decline, explicit issuer reinvitation and partner acceptance with monotonic versions', async () => {
    const invitation = await invited()
    const declined = await f.service.decide(f.authorities[1]!, invitation.passId, invitation.agreementId!, decision(invitation, 'DECLINE'))
    const reinvited = await f.service.invite(f.authorities[0]!, invitation.passId, { commandKey: f.key(), confirmed: true,
      partnerOrganizationId: f.organizationIds[1], expectedVersion: declined.version, termsHash: invitation.termsHash })
    expect(reinvited).toMatchObject({ agreementId: invitation.agreementId, status: 'INVITED', version: 3 })
    expect(await f.service.decide(f.authorities[1]!, invitation.passId, invitation.agreementId!, decision(reinvited))).toMatchObject({ status: 'ACCEPTED', version: 4 })
  })
  it('does not overwrite a pending or accepted invitation with a new command', async () => {
    const invitation = await invited()
    await expect(f.service.invite(f.authorities[0]!, invitation.passId, { commandKey: f.key(), confirmed: true,
      partnerOrganizationId: f.organizationIds[1], expectedVersion: invitation.version, termsHash: invitation.termsHash })).rejects.toMatchObject({ code: 'NETWORK_PASS_TRANSITION_CONFLICT' })
  })
  it('allows the partner to revoke accepted consent without activating or modifying holders', async () => {
    const invitation = await invited(), accepted = await f.service.decide(f.authorities[1]!, invitation.passId, invitation.agreementId!, decision(invitation))
    expect(await f.service.decide(f.authorities[1]!, invitation.passId, invitation.agreementId!, decision(accepted, 'REVOKE'))).toMatchObject({ status: 'REVOKED', version: 3 })
    expect(await f.owner.customerNetworkPassHolder.count({ where: { passId: invitation.passId } })).toBe(0)
  })
  it('serializes competing partner decisions so exactly one transition commits', async () => {
    const invitation = await invited()
    const results = await Promise.allSettled([
      f.service.decide(f.authorities[1]!, invitation.passId, invitation.agreementId!, decision(invitation)),
      f.service.decide(f.authorities[1]!, invitation.passId, invitation.agreementId!, decision(invitation, 'DECLINE')),
    ])
    expect(results.filter(row => row.status === 'fulfilled')).toHaveLength(1)
    expect(results.filter(row => row.status === 'rejected')).toHaveLength(1)
    expect((await f.owner.networkPassAgreement.findUniqueOrThrow({ where: { id: invitation.agreementId! } })).version).toBe(2)
    expect(await f.owner.networkPassCommand.count({ where: { agreementId: invitation.agreementId } })).toBe(2)
  })
  it('rechecks live session expiry, disabled actor and membership revocation inside each transaction', async () => {
    const invitation = await invited(), authority = f.authorities[1]!
    const session = await f.owner.session.findUniqueOrThrow({ where: { id: authority.sessionId } })
    await f.owner.session.update({ where: { id: authority.sessionId }, data: { expiresAt: new Date(0) } })
    try { await expect(f.service.decide(authority, invitation.passId, invitation.agreementId!, decision(invitation))).rejects.toMatchObject({ status: 401 }) }
    finally { await f.owner.session.update({ where: { id: authority.sessionId }, data: { expiresAt: session.expiresAt } }) }
    await f.owner.user.update({ where: { id: authority.actorId }, data: { disabledAt: new Date() } })
    try { await expect(f.service.decide(authority, invitation.passId, invitation.agreementId!, decision(invitation))).rejects.toMatchObject({ status: 401 }) }
    finally { await f.owner.user.update({ where: { id: authority.actorId }, data: { disabledAt: null } }) }
    const membership = await f.owner.membership.findFirstOrThrow({ where: { organizationId: authority.organizationId, userId: authority.actorId } })
    await f.owner.membership.update({ where: { id: membership.id }, data: { deletedAt: new Date() } })
    try { await expect(f.service.decide(authority, invitation.passId, invitation.agreementId!, decision(invitation))).rejects.toMatchObject({ status: 403 }) }
    finally { await f.owner.membership.update({ where: { id: membership.id }, data: { deletedAt: null } }) }
  })
  it('fails closed for an ADMIN membership assigned a missing custom role', async () => {
    const authority = f.authorities[1]!, membership = await f.owner.membership.findFirstOrThrow({ where: { organizationId: authority.organizationId, userId: authority.actorId } })
    await f.owner.membership.update({ where: { id: membership.id }, data: { customRoleId: `${f.prefix}_missing_role` } })
    try { await expect(f.service.list(authority)).rejects.toMatchObject({ status: 403 }) }
    finally { await f.owner.membership.update({ where: { id: membership.id }, data: { customRoleId: null } }) }
  })
  it('blocks forged initial credit/time/name snapshots and arbitrary terms digests in raw app SQL', async () => {
    const pass = await created(), snapshot = await f.service.previewTerms(f.authorities[0]!, pass.passId, f.organizationIds[1]!)
    for (const delta of [{ credits: 999 }, { validDays: 999 }, { name: 'STUVIN forged terms' }, { schemaVersion: 2 }]) {
      await expect(f.transaction(0, async repository => {
        const terms = { ...snapshot.terms, ...delta }, hash = await repository.hash(terms)
        return repository.tx.networkPassAgreement.create({ data: { passId: pass.passId, issuerOrganizationId: f.organizationIds[0]!,
          partnerOrganizationId: f.organizationIds[1]!, termsSnapshot: terms, termsHash: hash } })
      }, true)).rejects.toThrow()
    }
    await expect(f.transaction(0, repository => repository.tx.networkPassAgreement.create({ data: {
      passId: pass.passId, issuerOrganizationId: f.organizationIds[0]!, partnerOrganizationId: f.organizationIds[1]!,
      termsSnapshot: { ...snapshot.terms }, termsHash: '0'.repeat(64),
    } }), true)).rejects.toThrow()
    expect(await f.owner.networkPassAgreement.count({ where: { passId: pass.passId } })).toBe(0)
  })
  it('rejects a raw non-create journal with a null terms hash before deferred evidence checks', async () => {
    const pass = await created(), snapshot = await f.service.previewTerms(f.authorities[0]!, pass.passId, f.organizationIds[1]!)
    await expect(f.transaction(0, async repository => {
      const agreement = await repository.tx.networkPassAgreement.create({ data: { passId: pass.passId,
        issuerOrganizationId: f.organizationIds[0]!, partnerOrganizationId: f.organizationIds[1]!, termsSnapshot: { ...snapshot.terms }, termsHash: snapshot.hash } })
      const commandId = f.key(), commandKey = f.key()
      const intentSnapshot = { schemaVersion: 1, organizationId: f.organizationIds[0]!, actorId: f.userIds[0]!, operation: 'INVITE', targetId: pass.passId,
        input: { commandKey, confirmed: true, partnerOrganizationId: f.organizationIds[1]!, expectedVersion: 0, termsHash: null } }
      return repository.tx.networkPassCommand.create({ data: { id: commandId, commandKey, organizationId: f.organizationIds[0]!, actorId: f.userIds[0]!,
        sessionId: f.sessionIds[0]!, intentHash: await repository.hash(intentSnapshot), intentSnapshot, operation: 'INVITE', passId: pass.passId,
        issuerOrganizationId: f.organizationIds[0]!, partnerOrganizationId: f.organizationIds[1]!, agreementId: agreement.id,
        expectedVersion: 0, version: 1, previousStatus: null, status: 'INVITED', termsHash: null, reason: null,
        result: { commandId, commandKey, organizationId: f.organizationIds[0]!, actorId: f.userIds[0]!, operation: 'INVITE', passId: pass.passId,
          issuerOrganizationId: f.organizationIds[0]!, partnerOrganizationId: f.organizationIds[1]!, agreementId: agreement.id,
          status: 'INVITED', version: 1, termsHash: null, replayed: false, checkoutAvailable: false } } })
    }, true)).rejects.toThrow(/NETWORK_PASS_COMMAND_PROJECTION_INVALID|network_pass_command_binding/)
    expect(await f.owner.networkPassAgreement.count({ where: { passId: pass.passId } })).toBe(0)
  })
  it('blocks the current suspended studio even when its actor remains ADMIN', async () => {
    const authority = f.authorities[2]!
    const subscription = await f.owner.platformSubscription.create({ data: { organizationId: authority.organizationId, planTier: 'SCALE', status: 'SUSPENDED',
      preferredProvider: 'MANUAL', currentPeriodStart: new Date(), currentPeriodEnd: new Date(Date.now() + 86400000) } })
    try { await expect(f.service.create(authority, f.createInput())).rejects.toMatchObject({ code: 'NETWORK_PASS_STUDIO_RESTRICTED', status: 403 }) }
    finally { await f.owner.platformSubscription.delete({ where: { id: subscription.id } }) }
  })
  it('requires a journal for direct pass or agreement projection inserts at commit', async () => {
    const createdPass = await created(), pass = await f.owner.networkMembershipPass.findUniqueOrThrow({ where: { id: createdPass.passId } })
    await expect(f.transaction(0, repository => repository.tx.networkMembershipPass.create({ data: {
      networkId: pass.networkId, name: 'STUVIN missing command fixture', price: '100000', currency: 'VND',
    } }), true)).rejects.toThrow()
    const preview = await f.service.previewTerms(f.authorities[0]!, pass.id, f.organizationIds[1]!)
    await expect(f.transaction(0, repository => repository.tx.networkPassAgreement.create({ data: { passId: pass.id,
      issuerOrganizationId: f.organizationIds[0]!, partnerOrganizationId: f.organizationIds[1]!, termsSnapshot: { ...preview.terms }, termsHash: preview.hash,
    } }), true)).rejects.toThrow()
    expect(await f.owner.networkPassAgreement.count({ where: { passId: pass.id } })).toBe(0)
  })
  for (const target of ['audit_logs_business', 'outbox_events'] as const) {
    it(`rolls back projection and journal when ${target} evidence fails`, async () => {
      const pass = await created(), snapshot = await f.service.previewTerms(f.authorities[0]!, pass.passId, f.organizationIds[1]!)
      const fault = `${f.prefix}_${target === 'outbox_events' ? 'outbox' : 'audit'}_fault`
      await f.owner.$executeRawUnsafe(`CREATE FUNCTION public.${fault}() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $fn$ BEGIN IF NEW."organizationId"='${f.organizationIds[0]}' THEN RAISE EXCEPTION 'STUVIN C1 evidence fixture fault'; END IF; RETURN NEW; END $fn$`)
      try {
        await f.owner.$executeRawUnsafe(`CREATE TRIGGER ${fault} BEFORE INSERT ON public.${target} FOR EACH ROW EXECUTE FUNCTION public.${fault}()`)
        try {
          await expect(f.service.invite(f.authorities[0]!, pass.passId, { commandKey: f.key(), confirmed: true, expectedVersion: 0,
            partnerOrganizationId: f.organizationIds[1], termsHash: snapshot.hash })).rejects.toThrow()
          expect(await f.owner.networkPassAgreement.count({ where: { passId: pass.passId } })).toBe(0)
          expect(await f.owner.networkPassCommand.count({ where: { passId: pass.passId } })).toBe(1)
        } finally { await f.owner.$executeRawUnsafe(`DROP TRIGGER IF EXISTS ${fault} ON public.${target}`) }
      } finally { await f.owner.$executeRawUnsafe(`DROP FUNCTION IF EXISTS public.${fault}()` ) }
    })
  }
  it('does not expose holder PII to a consenting partner or create financial rights during governance', async () => {
    const invitation = await invited()
    await f.service.decide(f.authorities[1]!, invitation.passId, invitation.agreementId!, decision(invitation))
    expect(await f.transaction(1, repository => repository.tx.customerNetworkPassHolder.findMany({ where: { customerId: f.customerId } }))).toEqual([])
    expect(await f.transaction(0, repository => repository.tx.customerNetworkPassHolder.count({ where: { customerId: f.customerId } }))).toBe(1)
    expect(await f.owner.invoice.count({ where: { organizationId: { in: f.organizationIds } } })).toBe(0)
    expect(await f.owner.payment.count({ where: { organizationId: { in: f.organizationIds } } })).toBe(0)
  })
  it('exposes only partner IDs through the lookup and grants the app no writer through it', async () => {
    await f.transaction(0, async repository => {
      const rows = await repository.tx.$queryRaw<Array<{ id: string | null }>>`SELECT public.stuvin_network_partner_lookup(${f.organizationIds[1]}) AS id`
      expect(rows).toEqual([{ id: f.organizationIds[1] }])
      expect(await repository.tx.$queryRaw`SELECT * FROM public.stuvin_network_partner_lookup_rows`).toEqual([])
      await repository.tx.$executeRaw`SELECT set_config('app.network_partner_id',${f.organizationIds[2]},true)`
      await repository.assertPartner(f.organizationIds[1]!, f.organizationIds[0]!)
      const [restored] = await repository.tx.$queryRaw<Array<{ target: string }>>`SELECT current_setting('app.network_partner_id',true) AS target`
      expect(restored!.target).toBe(f.organizationIds[2])
      expect(await repository.tx.$queryRaw`SELECT * FROM public.stuvin_network_partner_lookup_rows`).toEqual([{ id: f.organizationIds[2] }])
      await repository.tx.$executeRaw`SELECT set_config('app.network_partner_id','',true)`
      const [permissions] = await repository.tx.$queryRaw<Array<{ write: boolean; columnWrite: boolean }>>`
        SELECT has_table_privilege('stuvin_app','public.stuvin_network_partner_lookup_rows','INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') AS write,
         has_any_column_privilege('stuvin_app','public.stuvin_network_partner_lookup_rows','INSERT,UPDATE,REFERENCES') AS "columnWrite"`
      expect(permissions).toEqual({ write: false, columnWrite: false })
    })
    await expect(f.transaction(0, repository => repository.tx.$executeRaw`UPDATE public.stuvin_network_partner_lookup_rows SET id=${f.key()} WHERE id=${f.organizationIds[1]}`, true)).rejects.toThrow('permission denied')
  })
  it('does not invite an archived partner even when its organization FK still exists', async () => {
    const pass = await created(), preview = await f.service.previewTerms(f.authorities[0]!, pass.passId, f.organizationIds[1]!)
    await f.owner.organization.update({ where: { id: f.organizationIds[1]! }, data: { deletedAt: new Date() } })
    try {
      await expect(f.service.invite(f.authorities[0]!, pass.passId, { commandKey: f.key(), confirmed: true,
        partnerOrganizationId: f.organizationIds[1], expectedVersion: 0, termsHash: preview.hash })).rejects.toMatchObject({ code: 'NETWORK_PASS_PARTNER_INVALID' })
      expect(await f.owner.networkPassAgreement.count({ where: { passId: pass.passId } })).toBe(0)
    } finally { await f.owner.organization.update({ where: { id: f.organizationIds[1]! }, data: { deletedAt: null } }) }
  })
  it('holds the actual partner row until the authorized lookup transaction ends', async () => {
    let release!: () => void, readerReady!: () => void, writerReady!: () => void
    const released = new Promise<void>(resolve => { release = resolve })
    const readerStarted = new Promise<void>(resolve => { readerReady = resolve })
    const writerStarted = new Promise<void>(resolve => { writerReady = resolve })
    let readerPid = 0, writerPid = 0
    const rollback = new Error('STUVIN rollback partner lifecycle race fixture')
    const reader = f.track(f.transaction(0, async repository => {
      const [row] = await repository.tx.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() AS pid`
      readerPid = row!.pid
      await repository.assertPartner(f.organizationIds[1]!, f.organizationIds[0]!)
      readerReady()
      await released
    }))
    let writer: Promise<void> | undefined
    try {
      await readerStarted
      // A selective lookup must not lock an unrelated studio.
      const unrelatedRollback = new Error('STUVIN rollback unrelated studio fixture')
      await f.owner.$transaction(async tx => {
        await tx.$executeRaw`SET LOCAL lock_timeout='500ms'`
        await tx.organization.update({ where: { id: f.organizationIds[2]! }, data: { deletedAt: new Date() } })
        throw unrelatedRollback
      }).catch(error => { if (error !== unrelatedRollback) throw error })
      writer = f.track(f.transaction(1, async repository => {
        const [row] = await repository.tx.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() AS pid`
        writerPid = row!.pid
        writerReady()
        await repository.tx.organization.update({ where: { id: f.organizationIds[1]! }, data: { deletedAt: new Date() } })
        throw rollback
      }, true).catch(error => { if (error !== rollback) throw error }))
      await writerStarted
      const deadline = Date.now() + 2000
      let blocked = false
      while (Date.now() < deadline && !blocked) {
        const [row] = await f.owner.$queryRaw<Array<{ blockers: number[] }>>`SELECT pg_blocking_pids(${writerPid}::int) AS blockers`
        blocked = row!.blockers.includes(readerPid)
        if (!blocked) await new Promise(resolve => setTimeout(resolve, 15))
      }
      expect(blocked).toBe(true)
    } finally { release(); await Promise.all([reader, writer]) }
    expect((await f.owner.organization.findUniqueOrThrow({ where: { id: f.organizationIds[1]! } })).deletedAt).toBeNull()
  })

  it('lets the active issuer revoke and replay consent after the partner studio is archived', async () => {
    const invite = await invited()
    const accepted = await f.service.decide(f.authorities[1]!, invite.passId, invite.agreementId!, decision(invite))
    await f.owner.organization.update({ where: { id: f.organizationIds[1]! }, data: { deletedAt: new Date() } })
    try {
      const command = decision(accepted, 'REVOKE')
      const revoked = await f.service.decide(f.authorities[0]!, accepted.passId, accepted.agreementId!, command)
      expect(revoked).toMatchObject({ status: 'REVOKED', version: 3 })
      expect(await f.service.decide(f.authorities[0]!, accepted.passId, accepted.agreementId!, command)).toMatchObject({ commandId: revoked.commandId, replayed: true })
    } finally { await f.owner.organization.update({ where: { id: f.organizationIds[1]! }, data: { deletedAt: null } }) }
  })

})
