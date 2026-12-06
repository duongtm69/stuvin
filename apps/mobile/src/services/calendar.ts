/**
 * Calendar Integration Service for STUVIN Mobile App
 *
 * Provides utilities to generate calendar events, ICS files,
 * and deep link intents for adding class bookings to device calendar.
 */

import * as Linking from 'expo-linking'

export interface CalendarEventParams {
  title: string
  description?: string
  location?: string
  startDate: string // ISO string
  endDate: string   // ISO string
}

export class CalendarService {
  private static instance: CalendarService

  static getInstance(): CalendarService {
    if (!this.instance) {
      this.instance = new CalendarService()
    }
    return this.instance
  }

  /**
   * Builds an RFC 5545 standard iCalendar (ICS) formatted string.
   */
  generateIcsString(event: CalendarEventParams): string {
    const formatIcsDate = (iso: string) => {
      return new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
    }

    const start = formatIcsDate(event.startDate)
    const end = formatIcsDate(event.endDate)
    const now = formatIcsDate(new Date().toISOString())
    const uid = `stuvin_${Date.now()}@stuvin.com`

    return [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//STUVIN Studio//Customer Mobile App//EN',
      'CALSCALE:GREGORIAN',
      'BEGIN:VEVENT',
      `UID:${uid}`,
      `DTSTAMP:${now}`,
      `DTSTART:${start}`,
      `DTEND:${end}`,
      `SUMMARY:${this.escapeIcsText(event.title)}`,
      `DESCRIPTION:${this.escapeIcsText(event.description || 'Lớp tập tại STUVIN Studio')}`,
      `LOCATION:${this.escapeIcsText(event.location || 'STUVIN Studio')}`,
      'STATUS:CONFIRMED',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n')
  }

  private escapeIcsText(text: string): string {
    return text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n')
  }

  /**
   * Opens Google Calendar / Native Calendar web intent to seamlessly add event.
   */
  async openAddToCalendar(event: CalendarEventParams): Promise<boolean> {
    const formatGoogleDate = (iso: string) => {
      return new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
    }

    const start = formatGoogleDate(event.startDate)
    const end = formatGoogleDate(event.endDate)

    const googleCalendarUrl = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(
      event.title,
    )}&dates=${start}/${end}&details=${encodeURIComponent(
      event.description || 'Lớp tập tại STUVIN Studio',
    )}&location=${encodeURIComponent(event.location || 'STUVIN Studio')}`

    try {
      const supported = await Linking.canOpenURL(googleCalendarUrl)
      if (supported) {
        await Linking.openURL(googleCalendarUrl)
        return true
      }
    } catch {
      // Fallback
    }

    return false
  }
}

export const calendarService = CalendarService.getInstance()
