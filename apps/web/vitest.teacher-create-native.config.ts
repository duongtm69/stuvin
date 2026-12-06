import { defineConfig } from 'vitest/config'
import base from './vitest.config'

// Keep the standard Web aliases and runtime, but replace its test discovery glob.
// Object spreading is deliberate: array-merging include would rediscover the default suite.
export default defineConfig({
  ...base,
  test: {
    ...base.test,
    include: ['tests/teacher-create.real-db.native.ts'],
    passWithNoTests: false,
  },
})
