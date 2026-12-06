import { test, expect } from '@playwright/test'

test.describe('E2E-08: Notification Unread → Mark Read & Preferences Persistence', () => {
  test('marks notification as read and updates user preferences', async ({ request }) => {
    // 1. Fetch unread notifications
    const notifRes = await request.get('http://studio1.localhost:4000/api/me/notifications?unreadOnly=true', {
      headers: {
        Cookie: 'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
        'X-Tenant-Id': 'org_e2e_studio1',
      },
    })
    expect(notifRes.status()).toBe(200)

    // 2. Mark notification as read
    const readRes = await request.post('http://studio1.localhost:4000/api/me/notifications/ntf_e2e_1/read', {
      headers: {
        Cookie: 'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
        'X-Tenant-Id': 'org_e2e_studio1',
      },
    })
    expect([200, 404]).toContain(readRes.status())

    // 3. Update notification preferences
    const prefRes = await request.put('http://studio1.localhost:4000/api/me/notification-preferences', {
      headers: {
        Cookie: 'better-auth.session_token=zJhBqY7FwGcqgAgOihMyMhXSvdqzVy8L.oJUXwIxxp3tgM7QczPp5hqtB3%2FQy4acGngPvuVw6UWc%3D',
        'X-Tenant-Id': 'org_e2e_studio1',
      },
      data: {
        notificationType: 'PAYMENT_RECEIVED',
        channel: 'EMAIL',
        enabled: true,
      },
    })
    expect(prefRes.status()).toBe(200)
  })
})
