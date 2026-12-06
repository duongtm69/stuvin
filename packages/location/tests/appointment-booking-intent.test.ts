/** Ordered canonical DTO fixtures only; no runtime catalog or customer data. */
import {describe,it,expect} from 'vitest'
import {appointmentBookingIntent,appointmentBookingFeaturesEnabled} from '../src/appointment-catalog.contract.ts'
const input={actorUserId:'u',buyerId:'c',participantId:'d',offeringId:'o',instructorId:'i',locationId:'l',roomId:null,resourceIds:['b','a'],startAt:'2030-11-03T10:00:00Z',endAt:'2030-11-03T11:15:00Z',notes:null,mode:'HELD' as const,holdDurationSeconds:900}
const legacy='{"actor":"u","buyer":"c","participant":"d","offering":"o","instructor":"i","location":"l","room":null,"resources":["a","b"],"start":"2030-11-03T10:00:00.000Z","end":"2030-11-03T11:15:00.000Z","notes":null,"mode":"HELD","hold":900}'
describe('appointment durable intent compatibility',()=>{
 it('preserves the exact legacy serialization and leaves caller resources intact',()=>{expect(JSON.stringify(appointmentBookingIntent(input))).toBe(legacy);expect(input.resourceIds).toEqual(['b','a'])})
 it('keeps requested holds null and appends quoted commercial identity deterministically',()=>{expect(JSON.stringify(appointmentBookingIntent({...input,mode:'REQUESTED',holdDurationSeconds:300,catalogQuoteId:'q',catalogQuoteHash:'a'.repeat(64)}))).toBe(legacy.replace('"mode":"HELD","hold":900}',`"mode":"REQUESTED","hold":null,"catalogQuoteId":"q","catalogQuoteHash":"${'a'.repeat(64)}"}`))})
 it('distinguishes buyer, participant and submitted notes in the original command intent',()=>{expect(appointmentBookingIntent({...input,participantId:'other'})).not.toEqual(appointmentBookingIntent(input));expect(appointmentBookingIntent({...input,notes:''})).not.toEqual(appointmentBookingIntent(input))})
})

describe('appointment booking feature defaults',()=>{
 it('requires explicit Portal enablement while Appointments defaults on for staff',()=>{expect(appointmentBookingFeaturesEnabled([],'PORTAL')).toBe(false);expect(appointmentBookingFeaturesEnabled([],'STAFF')).toBe(true);expect(appointmentBookingFeaturesEnabled([{key:'feature_appointments_enabled',enabled:true}],'PORTAL')).toBe(false)})
 it('allows Portal only with its enabled flag and no Appointments disable',()=>{const portal={key:'feature_customer_portal_enabled',enabled:true};expect(appointmentBookingFeaturesEnabled([portal],'PORTAL')).toBe(true);expect(appointmentBookingFeaturesEnabled([portal,{key:'feature_appointments_enabled',enabled:false}],'PORTAL')).toBe(false);expect(appointmentBookingFeaturesEnabled([portal,{key:'feature_appointments_enabled',enabled:true}],'PORTAL')).toBe(true)})
 it('does not apply the Portal sales flag to staff and ignores unrelated flags',()=>{expect(appointmentBookingFeaturesEnabled([{key:'feature_customer_portal_enabled',enabled:false}],'STAFF')).toBe(true);expect(appointmentBookingFeaturesEnabled([{key:'feature_appointments_enabled',enabled:false}],'STAFF')).toBe(false);expect(appointmentBookingFeaturesEnabled([{key:'unrelated',enabled:true}],'PORTAL')).toBe(false)})
})
