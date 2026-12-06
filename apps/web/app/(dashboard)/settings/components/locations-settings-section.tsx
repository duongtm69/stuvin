'use client'

import { useState, type FormEvent } from 'react'
import { useLocale } from 'next-intl'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

interface RoomItem {
  id: string
  name: string
  capacity: number | null
  status: 'ACTIVE' | 'ARCHIVED'
}

interface LocationItem {
  id: string
  name: string
  address: string | null
  timezone: string | null
  status: 'ACTIVE' | 'ARCHIVED'
  rooms: RoomItem[]
}

async function requestData<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init)
  if (!response.ok) throw new Error(String(response.status))
  const result = await response.json() as { data: T }
  return result.data
}

export function LocationsSettingsSection() {
  const isEn = useLocale() === 'en'
  const queryClient = useQueryClient()
  const [locationName, setLocationName] = useState('')
  const [locationAddress, setLocationAddress] = useState('')
  const [roomLocationId, setRoomLocationId] = useState('')
  const [roomName, setRoomName] = useState('')
  const [roomCapacity, setRoomCapacity] = useState('')
  const [notice, setNotice] = useState('')

  const locationsQuery = useQuery({
    queryKey: ['settings-locations'],
    queryFn: () => requestData<LocationItem[]>('/api/locations'),
  })
  const locations = locationsQuery.data ?? []
  const activeLocations = locations.filter((location) => location.status === 'ACTIVE')
  const selectedLocationId = roomLocationId
    ? (activeLocations.some((location) => location.id === roomLocationId) ? roomLocationId : '')
    : activeLocations[0]?.id ?? ''

  const createLocation = useMutation({
    mutationFn: (input: { name: string; address?: string }) =>
      requestData<LocationItem>('/api/locations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      }),
    onSuccess: (location) => {
      setLocationName('')
      setLocationAddress('')
      setRoomLocationId(location.id)
      setNotice(isEn ? 'Location created.' : 'Đã tạo cơ sở.')
      void queryClient.invalidateQueries({ queryKey: ['settings-locations'] })
    },
    onError: () => setNotice(''),
  })
  const createRoom = useMutation({
    mutationFn: (input: { locationId: string; name: string; capacity: number }) =>
      requestData<RoomItem>('/api/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      }),
    onSuccess: () => {
      setRoomName('')
      setRoomCapacity('')
      setNotice(isEn ? 'Room created.' : 'Đã tạo phòng.')
      void queryClient.invalidateQueries({ queryKey: ['settings-locations'] })
    },
    onError: () => setNotice(''),
  })

  function submitLocation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = locationName.trim()
    if (!name) return
    setNotice('')
    createLocation.mutate({
      name,
      ...(locationAddress.trim() ? { address: locationAddress.trim() } : {}),
    })
  }

  function submitRoom(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = roomName.trim()
    const capacity = Number(roomCapacity)
    if (!selectedLocationId || !name || !Number.isInteger(capacity) || capacity < 1) return
    setNotice('')
    createRoom.mutate({ locationId: selectedLocationId, name, capacity })
  }

  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6">
        <h2 className="text-lg font-bold text-[var(--color-text-primary)]">
          {isEn ? 'Locations and rooms' : 'Cơ sở và phòng tập'}
        </h2>
        <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
          {isEn ? 'Locations and capacities saved for this studio.' : 'Danh sách cơ sở và sức chứa đã lưu của studio.'}
        </p>
        {locationsQuery.isLoading ? (
          <p className="mt-5 text-sm text-[var(--color-text-secondary)]">{isEn ? 'Loading locations…' : 'Đang tải cơ sở…'}</p>
        ) : locationsQuery.isError ? (
          <p role="alert" className="mt-5 text-sm text-rose-600">{isEn ? 'Could not load locations. Check your access and try again.' : 'Không thể tải cơ sở. Kiểm tra quyền truy cập và thử lại.'}</p>
        ) : locations.length === 0 ? (
          <p className="mt-5 text-sm text-[var(--color-text-secondary)]">{isEn ? 'No locations have been created.' : 'Chưa có cơ sở nào được tạo.'}</p>
        ) : (
          <div className="mt-5 space-y-4">
            {locations.map((location) => (
              <div key={location.id} className="rounded-lg border border-[var(--color-border)] p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="font-semibold text-[var(--color-text-primary)]">{location.name}</h3>
                    {location.address && <p className="text-sm text-[var(--color-text-secondary)]">{location.address}</p>}
                    {location.timezone && <p className="text-xs text-[var(--color-text-secondary)]">{location.timezone}</p>}
                  </div>
                  <span className="text-xs text-[var(--color-text-secondary)]">
                    {location.status === 'ACTIVE'
                      ? (isEn ? 'Active' : 'Đang hoạt động')
                      : (isEn ? 'Archived' : 'Đã lưu trữ')}
                  </span>
                </div>
                {location.rooms.length === 0 ? (
                  <p className="mt-3 text-sm text-[var(--color-text-secondary)]">{isEn ? 'No rooms at this location.' : 'Cơ sở này chưa có phòng.'}</p>
                ) : (
                  <ul className="mt-3 divide-y divide-[var(--color-border)]">
                    {location.rooms.map((room) => (
                      <li key={room.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
                        <span className="font-medium text-[var(--color-text-primary)]">{room.name}</span>
                        <span className="text-[var(--color-text-secondary)]">
                          {room.capacity == null
                            ? (isEn ? 'Capacity not set' : 'Chưa đặt sức chứa')
                            : (isEn ? `${room.capacity} places` : `${room.capacity} chỗ`)}
                          {room.status === 'ARCHIVED' && (isEn ? ' · Archived' : ' · Đã lưu trữ')}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {notice && <p role="status" className="text-sm text-emerald-700">{notice}</p>}

      <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6">
        <h3 className="font-semibold text-[var(--color-text-primary)]">{isEn ? 'Add location' : 'Thêm cơ sở'}</h3>
        <form onSubmit={submitLocation} className="mt-4 grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="new-location-name" className="mb-1 block text-sm">{isEn ? 'Location name' : 'Tên cơ sở'}</label>
            <input id="new-location-name" required maxLength={160} value={locationName} onChange={(event) => setLocationName(event.target.value)}
              className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm" />
          </div>
          <div>
            <label htmlFor="new-location-address" className="mb-1 block text-sm">{isEn ? 'Address (optional)' : 'Địa chỉ (không bắt buộc)'}</label>
            <input id="new-location-address" maxLength={500} value={locationAddress} onChange={(event) => setLocationAddress(event.target.value)}
              className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm" />
          </div>
          <div className="sm:col-span-2">
            <button type="submit" disabled={createLocation.isPending}
              className="rounded-lg bg-[var(--color-primary)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              {createLocation.isPending ? (isEn ? 'Creating…' : 'Đang tạo…') : (isEn ? 'Create location' : 'Tạo cơ sở')}
            </button>
            {createLocation.isError && <p role="alert" className="mt-2 text-sm text-rose-600">{isEn ? 'Could not create location.' : 'Không thể tạo cơ sở.'}</p>}
          </div>
        </form>
      </section>

      <section className="rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-6">
        <h3 className="font-semibold text-[var(--color-text-primary)]">{isEn ? 'Add room' : 'Thêm phòng'}</h3>
        {activeLocations.length === 0 && (
          <p className="mt-2 text-sm text-[var(--color-text-secondary)]">{isEn ? 'Create an active location first.' : 'Hãy tạo cơ sở đang hoạt động trước.'}</p>
        )}
        <form onSubmit={submitRoom} className="mt-4 grid gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="new-room-location" className="mb-1 block text-sm">{isEn ? 'Location' : 'Cơ sở'}</label>
            <select id="new-room-location" required disabled={activeLocations.length === 0} value={selectedLocationId}
              onChange={(event) => setRoomLocationId(event.target.value)}
              className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm">
              {!selectedLocationId && <option value="">{isEn ? 'Select an active location' : 'Chọn cơ sở đang hoạt động'}</option>}
              {activeLocations.map((location) => <option key={location.id} value={location.id}>{location.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="new-room-name" className="mb-1 block text-sm">{isEn ? 'Room name' : 'Tên phòng'}</label>
            <input id="new-room-name" required maxLength={160} value={roomName} onChange={(event) => setRoomName(event.target.value)}
              className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm" />
          </div>
          <div>
            <label htmlFor="new-room-capacity" className="mb-1 block text-sm">{isEn ? 'Capacity' : 'Sức chứa'}</label>
            <input id="new-room-capacity" required type="number" min={1} max={100000} step={1}
              value={roomCapacity} onChange={(event) => setRoomCapacity(event.target.value)}
              className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 text-sm" />
          </div>
          <div className="sm:col-span-3">
            <button type="submit" disabled={createRoom.isPending || !selectedLocationId}
              className="rounded-lg bg-[var(--color-primary)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
              {createRoom.isPending ? (isEn ? 'Creating…' : 'Đang tạo…') : (isEn ? 'Create room' : 'Tạo phòng')}
            </button>
            {createRoom.isError && <p role="alert" className="mt-2 text-sm text-rose-600">{isEn ? 'Could not create room.' : 'Không thể tạo phòng.'}</p>}
          </div>
        </form>
      </section>
    </div>
  )
}
