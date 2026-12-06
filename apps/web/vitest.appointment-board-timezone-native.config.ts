import { defineConfig } from 'vitest/config'
import base from './vitest.config'
export default defineConfig({...base,test:{...base.test,include:['tests/appointment-board-timezone.real-db.native.ts'],passWithNoTests:false}})
