import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'

const state = vi.hoisted(() => ({ authenticated: true, permitted: true }))
const locationRows = vi.hoisted(() => vi.fn(async (): Promise<unknown[]> => []))
const roomRows = vi.hoisted(() => vi.fn(async (): Promise<unknown[]> => []))
const createLocation = vi.hoisted(() => vi.fn(async () => ({ id: 'location_new', name: 'Cơ sở A' })))
const createRoom = vi.hoisted(() => vi.fn(async () => ({ id: 'room_new', name: 'Phòng A' })))
const updateLocation = vi.hoisted(() => vi.fn(async () => ({ id: 'location_a', name: 'Cơ sở mới' })))
const updateRoom = vi.hoisted(() => vi.fn(async () => ({ id: 'room_a', name: 'Phòng mới' })))

vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }))
vi.mock('@/lib/tenant', () => ({ requireTenant: vi.fn(async () => ({ organizationId: 'studio_a' })) }))
vi.mock('@stuvin/auth', () => {
  class ForbiddenError extends Error {}
  return {
    ForbiddenError,
    auth: { api: { getSession: vi.fn(async () => state.authenticated ? { user: { id: 'staff_a' } } : null) } },
    requirePermission: vi.fn(async () => {
      if (!state.permitted) throw new ForbiddenError('Forbidden')
    }),
    getEffectiveQuotaLimit: vi.fn(async () => 2),
  }
})
vi.mock('@stuvin/db', () => ({
  withTenantContext: vi.fn(async (_id, callback) => callback({
    location: { findMany: locationRows },
    room: { findMany: roomRows },
  })),
}))
vi.mock('@stuvin/location', () => ({
  LocationService: { createLocation, updateLocation },
  RoomService: { createRoom, updateRoom },
}))

import { requirePermission } from '@stuvin/auth'
import { withTenantContext } from '@stuvin/db'
import { GET as getLocations, POST as postLocation } from '../app/api/locations/route'
import { GET as getRooms, POST as postRoom } from '../app/api/rooms/route'
import { PUT as putLocation } from '../app/api/locations/[id]/route'
import { PUT as putRoom } from '../app/api/rooms/[id]/route'

function post(path: string, body: unknown, method: 'POST' | 'PUT' = 'POST') {
  return new NextRequest(`http://localhost${path}`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('Settings location and room APIs use real tenant records', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    state.authenticated = true
    state.permitted = true
    locationRows.mockResolvedValue([])
    roomRows.mockResolvedValue([])
  })

  it('reads locations and nested rooms only with both read permissions', async () => {
    locationRows.mockResolvedValueOnce([{ id: 'location_a', name: 'Cơ sở A', rooms: [] }])
    const response = await getLocations()
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ data: [{ id: 'location_a', rooms: [] }] })
    expect(withTenantContext).toHaveBeenCalledWith('studio_a', expect.any(Function))
    expect(requirePermission).toHaveBeenCalledWith('staff_a', 'studio_a', 'location.read')
    expect(requirePermission).toHaveBeenCalledWith('staff_a', 'studio_a', 'room.read')

    state.permitted = false
    expect((await getLocations()).status).toBe(403)
  })

  it('reads rooms through tenant context and checks room.read', async () => {
    roomRows.mockResolvedValueOnce([{ id: 'room_a', name: 'Phòng A', capacity: 6 }])
    const response = await getRooms()
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ data: [{ id: 'room_a', capacity: 6 }] })
    expect(withTenantContext).toHaveBeenCalledWith('studio_a', expect.any(Function))
    expect(requirePermission).toHaveBeenCalledWith('staff_a', 'studio_a', 'room.read')
  })

  it('rejects invalid location payloads before creating a record', async () => {
    expect((await postLocation(post('/api/locations', { name: ' ' }))).status).toBe(400)
    expect((await postLocation(post('/api/locations', { name: 'Cơ sở A', organizationId: 'studio_b' }))).status).toBe(400)
    expect(createLocation).not.toHaveBeenCalled()
  })

  it('creates a location with the tenant ID and current quota limit', async () => {
    const response = await postLocation(post('/api/locations', { name: ' Cơ sở A ' }))
    expect(response.status).toBe(201)
    expect(createLocation).toHaveBeenCalledWith('studio_a', { name: 'Cơ sở A' }, 2)
  })

  it('rejects invalid room capacity or forged organization ID', async () => {
    expect((await postRoom(post('/api/rooms', { locationId: 'location_a', name: 'Phòng A', capacity: 0 }))).status).toBe(400)
    expect((await postRoom(post('/api/rooms', { locationId: 'location_a', name: 'Phòng A', capacity: 6, organizationId: 'studio_b' }))).status).toBe(400)
    expect(createRoom).not.toHaveBeenCalled()
  })

  it('creates a room under a selected location in the current tenant', async () => {
    const response = await postRoom(post('/api/rooms', { locationId: 'location_a', name: ' Phòng A ', capacity: 6 }))
    expect(response.status).toBe(201)
    expect(createRoom).toHaveBeenCalledWith('studio_a', 'location_a', {
      locationId: 'location_a', name: 'Phòng A', capacity: 6,
    })
  })

  it('rejects tenant and ownership fields in location and room updates', async () => {
    const params = { params: Promise.resolve({ id: 'record_a' }) }
    const forgedLocation = post('/api/locations/record_a', { name: 'Cơ sở mới', organizationId: 'studio_b' }, 'PUT')
    const forgedRoom = post('/api/rooms/record_a', { name: 'Phòng mới', locationId: 'location_b' }, 'PUT')
    expect((await putLocation(forgedLocation, params)).status).toBe(400)
    expect((await putRoom(forgedRoom, params)).status).toBe(400)
    expect(updateLocation).not.toHaveBeenCalled()
    expect(updateRoom).not.toHaveBeenCalled()
  })

  it('updates only allowed fields under the current tenant', async () => {
    const params = { params: Promise.resolve({ id: 'record_a' }) }
    const locationRequest = post('/api/locations/record_a', { name: ' Cơ sở mới ' }, 'PUT')
    const roomRequest = post('/api/rooms/record_a', { name: ' Phòng mới ', capacity: 8 }, 'PUT')
    expect((await putLocation(locationRequest, params)).status).toBe(200)
    expect((await putRoom(roomRequest, params)).status).toBe(200)
    expect(updateLocation).toHaveBeenCalledWith('studio_a', 'record_a', { name: 'Cơ sở mới' })
    expect(updateRoom).toHaveBeenCalledWith('studio_a', 'record_a', { name: 'Phòng mới', capacity: 8 })
  })
})
