import { test, expect } from '@playwright/test'

test.describe('E2E-12: Spot Scheduling', () => {
  const headers = {
    Cookie: 'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
    'X-Tenant-Id': 'org_e2e_studio1',
  }

  test('Creates a Location, Room, SpotLayout, and updates it safely via OCC', async ({ request }) => {
    // 1. Create Location
    const locRes = await request.post('http://studio1.localhost:4000/api/locations', {
      headers,
      data: {
        name: 'E2E Location',
        status: 'ACTIVE',
      },
    })
    expect(locRes.status()).toBe(201)
    const location = (await locRes.json()).data

    // 2. Create Room
    const roomRes = await request.post('http://studio1.localhost:4000/api/rooms', {
      headers,
      data: {
        locationId: location.id,
        name: 'E2E Room',
        status: 'ACTIVE',
      },
    })
    expect(roomRes.status()).toBe(201)
    const room = (await roomRes.json()).data

    // 3. Create SpotLayout with spots
    const layoutRes = await request.post('http://studio1.localhost:4000/api/spot-layouts', {
      headers,
      data: {
        roomId: room.id,
        name: 'E2E Layout',
        spots: [
          { label: 'A1', x: 0, y: 0, ordering: 1 },
          { label: 'A2', x: 1, y: 0, ordering: 2 },
        ]
      },
    })
    expect(layoutRes.status()).toBe(201)
    const layout = (await layoutRes.json()).data

    expect(layout.spots).toHaveLength(2)
    expect(layout.version).toBe(1)
    expect(layout.spots[0].label).toBe('A1')

    // 4. Update SpotLayout (add a spot, update a spot, remove a spot) using atomic diff & expectedVersion
    const updateRes = await request.put(`http://studio1.localhost:4000/api/spot-layouts/${layout.id}`, {
      headers,
      data: {
        expectedVersion: 1, // OCC check
        name: 'E2E Layout Updated',
        spots: [
          { label: 'A1', x: 0, y: 0, ordering: 1 }, // Keep A1
          { label: 'A3', x: 2, y: 0, ordering: 3 }, // New A3
          // A2 is removed (will be soft-deleted)
        ]
      },
    })
    expect(updateRes.status()).toBe(200)
    const updatedLayout = (await updateRes.json()).data

    expect(updatedLayout.version).toBe(2)
    expect(updatedLayout.name).toBe('E2E Layout Updated')
    expect(updatedLayout.spots).toHaveLength(2)
    expect(updatedLayout.spots[0].label).toBe('A1')
    expect(updatedLayout.spots[1].label).toBe('A3')

    // 5. Test OCC failure (Expected version mismatch)
    const failRes = await request.put(`http://studio1.localhost:4000/api/spot-layouts/${layout.id}`, {
      headers,
      data: {
        expectedVersion: 1, // Stale version, current is 2
        name: 'E2E Layout OCC Failure',
      },
    })
    expect(failRes.status()).toBe(409)
    const failData = await failRes.json()
    expect(failData.code).toBe('CONCURRENCY_CONFLICT')
    expect(failData.error).toContain('Concurrency Error')
  })
})
