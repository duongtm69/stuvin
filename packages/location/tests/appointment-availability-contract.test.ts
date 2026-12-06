import { describe, expect, it } from 'vitest'
import { parseAppointmentSlotsRequest } from '../src/appointment-availability.contract'

const input={boardId:'board-a',expectedBoardVersion:1,expectedConfigurationVersion:2,serviceId:'service-a',instructorId:'instructor-a',locationId:'location-a',roomId:null,resourceIds:['resource-b','resource-a'],addons:[{addonId:'addon-b',quantity:2},{addonId:'addon-a',quantity:1}],date:'2028-02-29'}
describe('One-day live appointment slot request contract',()=>{
  it('canonicalizes identity lists without changing the requested local calendar date',()=>{
    expect(parseAppointmentSlotsRequest(input)).toEqual({...input,resourceIds:['resource-a','resource-b'],addons:[{addonId:'addon-a',quantity:1},{addonId:'addon-b',quantity:2}]})
    expect(input.resourceIds).toEqual(['resource-b','resource-a'])
  })
  for(const date of ['2026-02-29','2026-02-30','2026-13-01','2026-01-00','2026-1-01','2026-01-01T00:00:00Z','0999-01-01'])it(`rejects a malformed or rolled-over date ${date}`,()=>{
    expect(()=>parseAppointmentSlotsRequest({...input,date})).toThrow(expect.objectContaining({code:'APPOINTMENT_SLOTS_INPUT_INVALID'}))
  })
  for(const value of [0,-1,1.2,NaN,2147483647,'1',undefined])it(`requires actual positive integer revisions (${String(value)})`,()=>{
    expect(()=>parseAppointmentSlotsRequest({...input,expectedConfigurationVersion:value})).toThrow()
  })
  it('rejects duration, actor, timezone and multi-day overrides supplied by the caller',()=>{
    for(const extra of [{durationMinutes:1},{actorKind:'STAFF'},{timezone:'UTC'},{endDate:'2028-03-01'},{organizationId:'foreign'}])expect(()=>parseAppointmentSlotsRequest({...input,...extra})).toThrow()
  })
  it('rejects duplicate and unbounded resource/add-on choices and unknown add-on fields',()=>{
    for(const extra of [{resourceIds:['a','a']},{resourceIds:Array.from({length:51},(_,n)=>String(n))},{addons:[{addonId:'a',quantity:1},{addonId:'a',quantity:2}]},{addons:[{addonId:'a',quantity:0}]},{addons:[{addonId:'a',quantity:21}]},{addons:[{addonId:'a',quantity:1,durationMinutes:1}]}])expect(()=>parseAppointmentSlotsRequest({...input,...extra})).toThrow()
  })
})
