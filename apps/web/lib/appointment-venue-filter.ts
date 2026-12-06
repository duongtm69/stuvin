/** Venue identity comes from tenant catalog locations or the actual joined booking location. */
export interface AppointmentVenueLocation { id: string; name: string; organizationId?: string }
export interface AppointmentVenueBooking {
  organizationId?: string
  locationId?: string | null
  location?: AppointmentVenueLocation | null
}
export interface AppointmentVenueOption { id: string; name: string; label: string }

export function appointmentVenueOptions(organizationId: string | null, locations: ReadonlyArray<AppointmentVenueLocation>, appointments: ReadonlyArray<AppointmentVenueBooking>): AppointmentVenueOption[] {
  if (!organizationId) return []
  const names = new Map<string,string>()
  for (const location of locations) {
    if (location.name.trim() && (!location.organizationId || location.organizationId === organizationId)) names.set(location.id,location.name)
  }
  for (const appointment of appointments) {
    const location = appointment.location
    if (appointment.organizationId !== organizationId || !location || location.organizationId !== organizationId || location.id !== appointment.locationId || !location.name.trim()) continue
    if (!names.has(location.id)) names.set(location.id,location.name)
  }
  const nameCounts = new Map<string,number>()
  for (const name of names.values()) nameCounts.set(name,(nameCounts.get(name)??0)+1)
  return [...names].map(([id,name])=>({id,name,label:(nameCounts.get(name)??0)>1?`${name} (${id})`:name})).sort((left,right)=>left.name.localeCompare(right.name)||left.id.localeCompare(right.id))
}

/** A different account/session/studio or unavailable selection cannot keep filtering the new scope. */
export function appointmentVenueFilter(scopeKey: string | null, selection: {scopeKey: string | null; id: string | null}, venues: ReadonlyArray<AppointmentVenueOption>): string | null {
  return scopeKey && selection.scopeKey === scopeKey && venues.some(venue=>venue.id===selection.id) ? selection.id : null
}

/** HTML select values distinguish the All choice from every real database ID, including "ALL". */
export function appointmentVenueValue(id: string | null): string {
  return id === null ? 'all' : 'venue:'+id
}
export function readAppointmentVenueValue(value: string): string | null {
  return value.startsWith('venue:') ? value.slice('venue:'.length) : null
}

/** The venue dropdown exists only on Schedule; other tabs must not retain an invisible filter. */
export function appointmentMatchesVenue(appointment: Pick<AppointmentVenueBooking,'locationId'>, venueId: string | null, activeTab='schedule'): boolean {
  return activeTab !== 'schedule' || venueId === null || appointment.locationId === venueId
}
