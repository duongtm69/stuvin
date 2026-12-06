import { describe, expect, it } from 'vitest'
import { appointmentVenueOptions, appointmentVenueFilter, appointmentVenueValue, readAppointmentVenueValue, appointmentMatchesVenue } from '../lib/appointment-venue-filter'

// Declared projections of the actual catalog and joined appointment HTTP contracts.
const booking=(id: string,name: string,organizationId='org-a')=>({organizationId,locationId:id,location:{id,name,organizationId}})

describe('Actual appointment venue options and tenant-scoped filtering',()=>{
  it('keeps locations with identical names as separate real IDs and filters by ID rather than room/venue names',()=>{
    const venues=appointmentVenueOptions('org-a',[{id:'location-a',name:'STUVIN Studio'},{id:'location-b',name:'STUVIN Studio'}],[])
    expect(venues).toEqual([{id:'location-a',name:'STUVIN Studio',label:'STUVIN Studio (location-a)'},{id:'location-b',name:'STUVIN Studio',label:'STUVIN Studio (location-b)'}])
    expect(appointmentMatchesVenue(booking('location-a','STUVIN Studio'),'location-a')).toBe(true)
    expect(appointmentMatchesVenue(booking('location-b','STUVIN Studio'),'location-a')).toBe(false)
    expect(appointmentMatchesVenue({locationId:'room-a'},'location-a')).toBe(false)
  })
  it('retains an archived venue recorded in an existing booking when it is absent from active catalog options',()=>{
    const venues=appointmentVenueOptions('org-a',[{id:'live',name:'STUVIN active venue'}],[booking('archived','STUVIN archived venue')])
    expect(venues.map(row=>row.id).sort()).toEqual(['archived','live'])
    expect(appointmentVenueFilter('scope-a',{scopeKey:'scope-a',id:'archived'},venues)).toBe('archived')
    expect(appointmentMatchesVenue(booking('archived','STUVIN archived venue'),'archived')).toBe(true)
  })
  it('uses the current catalog name once per ID without mutating source arrays',()=>{
    const locations=[{id:'live',name:'STUVIN current venue'}],appointments=[booking('live','STUVIN old label')]
    const before=JSON.stringify({locations,appointments})
    expect(appointmentVenueOptions('org-a',locations,appointments)).toEqual([{id:'live',name:'STUVIN current venue',label:'STUVIN current venue'}])
    expect(JSON.stringify({locations,appointments})).toBe(before)
  })
  it('rejects foreign, unscoped and inconsistent joined locations rather than inventing a venue from room text',()=>{
    const foreign=booking('foreign','STUVIN foreign venue','org-b'), inconsistent={...booking('own','STUVIN own venue'),location:{id:'wrong',name:'STUVIN mismatched location',organizationId:'org-a'}}
    expect(appointmentVenueOptions('org-a',[{id:'foreign-catalog',name:'STUVIN foreign catalog',organizationId:'org-b'}],[foreign,inconsistent,{locationId:'missing-scope',location:{id:'missing-scope',name:'STUVIN unscoped venue',organizationId:'org-a'}},{organizationId:'org-a',locationId:'without-location',location:null}])).toEqual([])
  })
  it('resets stale, other-account/session/studio and unavailable selections to all venues',()=>{
    const venues=appointmentVenueOptions('org-a',[{id:'location-a',name:'STUVIN actual venue'}],[])
    expect(appointmentVenueFilter('scope-a',{scopeKey:'scope-a',id:'location-a'},venues)).toBe('location-a')
    expect(appointmentVenueFilter('scope-b',{scopeKey:'scope-a',id:'location-a'},venues)).toBeNull()
    expect(appointmentVenueFilter(null,{scopeKey:'scope-a',id:'location-a'},venues)).toBeNull()
    expect(appointmentVenueFilter('scope-a',{scopeKey:'scope-a',id:'missing'},venues)).toBeNull()
    expect(appointmentMatchesVenue({locationId:null},null)).toBe(true)
  })
  it('distinguishes the All option from actual string IDs including ALL, all and the value prefix',()=>{
    for (const id of ['ALL','all','venue:','']) {
      const venues=appointmentVenueOptions('org-a',[{id,name:'STUVIN actual venue'}],[])
      expect(appointmentVenueValue(id)).not.toBe(appointmentVenueValue(null))
      expect(readAppointmentVenueValue(appointmentVenueValue(id))).toBe(id)
      expect(appointmentVenueFilter('scope-a',{scopeKey:'scope-a',id},venues)).toBe(id)
      expect(appointmentMatchesVenue({locationId:id},id)).toBe(true)
      expect(appointmentMatchesVenue({locationId:'other'},id)).toBe(false)
    }
    expect(readAppointmentVenueValue(appointmentVenueValue(null))).toBeNull()
    expect(appointmentMatchesVenue({locationId:'other'},null)).toBe(true)
  })
  it('applies a selected venue only on Schedule and does not silently filter Reservations or Requests',()=>{
    const other=booking('other','STUVIN other venue')
    expect(appointmentMatchesVenue(other,'selected','schedule')).toBe(false)
    expect(appointmentMatchesVenue(other,'selected','reservations')).toBe(true)
    expect(appointmentMatchesVenue(other,'selected','requests')).toBe(true)
  })
  it('returns no invented options without tenant authority or source location evidence',()=>{
    expect(appointmentVenueOptions(null,[{id:'actual',name:'STUVIN actual venue'}],[booking('history','STUVIN historical venue')])).toEqual([])
    expect(appointmentVenueOptions('org-a',[],[])).toEqual([])
  })
})
