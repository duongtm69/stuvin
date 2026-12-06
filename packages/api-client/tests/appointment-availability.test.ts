import { afterEach, describe, expect, expectTypeOf, it, vi } from 'vitest'
import { createApiClient, type AppointmentSlotsRequest, type AppointmentSlotsView } from '../src/index'
import type { AppointmentSlotsRequest as ServerRequest, AppointmentSlotsView as ServerView } from '../../location/src/appointment-availability.contract'

const input:AppointmentSlotsRequest={boardId:'board-a',expectedBoardVersion:1,expectedConfigurationVersion:2,serviceId:'service-a',instructorId:'instructor-a',locationId:'location-a',roomId:null,resourceIds:[],addons:[],date:'2030-11-03'}
const view:AppointmentSlotsView={organizationId:'org-a',date:input.date,board:{id:input.boardId,version:1,configurationVersion:2,timezone:'America/New_York',slotInterval:30},selection:{serviceId:input.serviceId,instructorId:input.instructorId,locationId:input.locationId,roomId:null,resourceIds:[],addons:[]},catalogRevision:3,durationMinutes:30,generatedAt:'2030-11-01T00:00:00.000Z',slots:[{startAt:'2030-11-03T05:30:00.000Z',endAt:'2030-11-03T06:00:00.000Z',localStart:'01:30',utcOffsetMinutes:-240},{startAt:'2030-11-03T06:30:00.000Z',endAt:'2030-11-03T07:00:00.000Z',localStart:'01:30',utcOffsetMinutes:-300}]}
afterEach(()=>vi.unstubAllGlobals())
describe('Live appointment availability SDK with declared HTTP protocol doubles',()=>{
  it('keeps browser-safe DTO parity with the actual Location contract',()=>{
    expectTypeOf<AppointmentSlotsRequest>().toEqualTypeOf<ServerRequest>()
    expectTypeOf<AppointmentSlotsView>().toEqualTypeOf<ServerView>()
  })
  it('sends one exact scoped selection and keeps distinct UTC/offset values for a repeated local time',async()=>{
    const send=vi.fn(async()=>new Response(JSON.stringify({data:view}),{headers:{'Content-Type':'application/json'}}));vi.stubGlobal('fetch',send)
    const controller=new AbortController(),client=createApiClient({baseUrl:'https://api.example.invalid'})
    expect(await client.portal.appointmentSlots({...input,organizationId:'org-a'},{signal:controller.signal})).toEqual({data:view})
    expect(send).toHaveBeenCalledTimes(1)
    const [url,options]=send.mock.calls[0] as unknown as [string,RequestInit]
    expect(url).toBe('https://api.example.invalid/api/customer/appointment-slots');expect(options.method).toBe('POST')
    expect(JSON.parse(options.body as string)).toEqual({...input,organizationId:'org-a'})
    expect(options.credentials).toBe('include');expect(options.signal).toBeInstanceOf(AbortSignal)
  })
  it('keeps the server revision conflict so callers refresh options instead of silently using the old day',async()=>{
    const send=vi.fn(async()=>new Response(JSON.stringify({code:'APPOINTMENT_BOARD_SELECTION_STALE',error:'Board changed'}),{status:409,headers:{'Content-Type':'application/json'}}));vi.stubGlobal('fetch',send)
    await expect(createApiClient({baseUrl:'https://api.example.invalid'}).portal.appointmentSlots({...input,organizationId:'org-a'})).rejects.toMatchObject({status:409,rawCode:'APPOINTMENT_BOARD_SELECTION_STALE'})
    expect(send).toHaveBeenCalledTimes(1)
  })
})
