/**
 * Location and Distance Service for STUVIN Mobile App
 *
 * Implements Haversine formula for calculating distance in kilometers
 * between user coordinates and studio locations.
 */

export interface Coordinates {
  latitude: number
  longitude: number
}

export interface BaseStudioLocation {
  id: string
  name: string
  latitude?: number | null | undefined
  longitude?: number | null | undefined
}

export type WithStudioDistance<T> = T & {
  distanceKm: number | null
}

export class LocationService {
  private static instance: LocationService
  private userCoords: Coordinates | null = null

  static getInstance(): LocationService {
    if (!this.instance) {
      this.instance = new LocationService()
    }
    return this.instance
  }

  setUserCoordinates(coords: Coordinates | null): void {
    this.userCoords = coords
  }

  getUserCoordinates(): Coordinates | null {
    return this.userCoords
  }

  /**
   * Calculates the great-circle distance between two points on the Earth's surface
   * using the Haversine formula.
   * Returns distance in kilometers (rounded to 1 decimal place).
   */
  calculateDistanceKm(from: Coordinates, to: Coordinates): number {
    const R = 6371 // Earth radius in km
    const dLat = this.deg2rad(to.latitude - from.latitude)
    const dLon = this.deg2rad(to.longitude - from.longitude)
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(this.deg2rad(from.latitude)) *
        Math.cos(this.deg2rad(to.latitude)) *
        Math.sin(dLon / 2) *
        Math.sin(dLon / 2)
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
    const d = R * c
    return Math.round(d * 10) / 10
  }

  private deg2rad(deg: number): number {
    return deg * (Math.PI / 180)
  }

  /**
   * Enriches studios with distance from current user coordinates
   * and sorts ascending by distance.
   */
  sortStudiosByDistance<T extends BaseStudioLocation>(
    studios: T[],
    userCoords: Coordinates | null = this.userCoords,
  ): WithStudioDistance<T>[] {
    if (!userCoords) {
      return studios.map((s) => ({ ...s, distanceKm: null }))
    }

    const withDist = studios.map((s) => {
      if (typeof s.latitude === 'number' && typeof s.longitude === 'number') {
        const distanceKm = this.calculateDistanceKm(userCoords, {
          latitude: s.latitude,
          longitude: s.longitude,
        })
        return { ...s, distanceKm }
      }
      return { ...s, distanceKm: null }
    })

    return withDist.sort((a, b) => {
      if (a.distanceKm === null && b.distanceKm === null) return 0
      if (a.distanceKm === null) return 1
      if (b.distanceKm === null) return -1
      return (a.distanceKm ?? 0) - (b.distanceKm ?? 0)
    })
  }

  formatDistance(distanceKm?: number | null | undefined): string {
    if (distanceKm === null || distanceKm === undefined) return ''
    if (distanceKm < 1) {
      return `${Math.round(distanceKm * 1000)} m`
    }
    return `${distanceKm.toFixed(1)} km`
  }
}

export const locationService = LocationService.getInstance()
