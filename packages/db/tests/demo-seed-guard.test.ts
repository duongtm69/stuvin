import { describe, expect, it } from 'vitest'
import { assertDemoSeedSafe } from '../src/demo-seed-guard'

const cloneUrl = 'postgresql://demo:secret@127.0.0.1:5434/stuvin_demo_acceptance'

describe('isolated demo seed guard', () => {
  it('allows only an explicitly named local demo database', () => {
    expect(assertDemoSeedSafe({
      NODE_ENV: 'development',
      DATABASE_URL: cloneUrl,
      STUVIN_DEMO_SEED_CONFIRM: 'stuvin_demo_acceptance',
    })).toBe('stuvin_demo_acceptance')
  })

  it.each([
    { NODE_ENV: 'production', DATABASE_URL: cloneUrl, STUVIN_DEMO_SEED_CONFIRM: 'stuvin_demo_acceptance', ALLOW_PRODUCTION_SEED: 'true' },
    { NODE_ENV: 'development', DATABASE_URL: 'postgresql://demo:secret@db.example.com/stuvin_demo_acceptance', STUVIN_DEMO_SEED_CONFIRM: 'stuvin_demo_acceptance' },
    { NODE_ENV: 'development', DATABASE_URL: 'postgresql://demo:secret@127.0.0.1:5434/stuvin_dev', STUVIN_DEMO_SEED_CONFIRM: 'stuvin_dev' },
    { NODE_ENV: 'development', DATABASE_URL: 'postgresql://demo:secret@127.0.0.1:5434/stuvin_prod', STUVIN_DEMO_SEED_CONFIRM: 'stuvin_prod' },
    { NODE_ENV: 'development', DATABASE_URL: cloneUrl },
    { NODE_ENV: 'development', DATABASE_URL: cloneUrl, STUVIN_DEMO_SEED_CONFIRM: 'another_database' },
    { NODE_ENV: 'development', DATABASE_URL: 'not-a-url', STUVIN_DEMO_SEED_CONFIRM: 'stuvin_demo_acceptance' },
  ])('rejects unsafe target or missing confirmation: %j', (env) => {
    expect(() => assertDemoSeedSafe(env)).toThrow(/DEMO SEED ABORTED/)
  })
})
