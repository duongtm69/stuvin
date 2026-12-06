/**
 * apps/web/tests/locale-detection.test.ts
 *
 * Tests for automated visitor locale detection:
 * - Vietnam visitors (GeoIP / Country = VN, Timezone = Asia/Ho_Chi_Minh, or Vietnamese Accept-Language) -> 'vi'
 * - International visitors (GeoIP / Country != VN, Timezone outside Vietnam, or non-Vietnamese Accept-Language) -> 'en'
 */

import { describe, it, expect } from 'vitest'
import {
  detectLocaleFromCountry,
  detectLocaleFromTimezone,
  detectLocaleFromAcceptLanguage,
  detectLocaleFromHeaders,
  appendOrUpdateCookie,
} from '../lib/locale-detect'

describe('Locale Detection Engine', () => {
  describe('detectLocaleFromCountry', () => {
    it('returns "vi" for Vietnam country code "VN"', () => {
      expect(detectLocaleFromCountry('VN')).toBe('vi')
      expect(detectLocaleFromCountry('vn')).toBe('vi')
    })

    it('returns "en" for international country codes', () => {
      expect(detectLocaleFromCountry('US')).toBe('en')
      expect(detectLocaleFromCountry('GB')).toBe('en')
      expect(detectLocaleFromCountry('SG')).toBe('en')
      expect(detectLocaleFromCountry('AU')).toBe('en')
      expect(detectLocaleFromCountry('JP')).toBe('en')
      expect(detectLocaleFromCountry('FR')).toBe('en')
      expect(detectLocaleFromCountry('DE')).toBe('en')
    })

    it('returns null for unknown, empty, or pseudo countries', () => {
      expect(detectLocaleFromCountry(null)).toBeNull()
      expect(detectLocaleFromCountry('')).toBeNull()
      expect(detectLocaleFromCountry('XX')).toBeNull()
      expect(detectLocaleFromCountry('T1')).toBeNull()
    })
  })

  describe('detectLocaleFromTimezone', () => {
    it('returns "vi" for Vietnam timezones', () => {
      expect(detectLocaleFromTimezone('Asia/Ho_Chi_Minh')).toBe('vi')
      expect(detectLocaleFromTimezone('Asia/Saigon')).toBe('vi')
      expect(detectLocaleFromTimezone('asia/ho_chi_minh')).toBe('vi')
    })

    it('returns "en" for international timezones', () => {
      expect(detectLocaleFromTimezone('America/New_York')).toBe('en')
      expect(detectLocaleFromTimezone('America/Los_Angeles')).toBe('en')
      expect(detectLocaleFromTimezone('Europe/London')).toBe('en')
      expect(detectLocaleFromTimezone('Asia/Singapore')).toBe('en')
      expect(detectLocaleFromTimezone('Asia/Tokyo')).toBe('en')
      expect(detectLocaleFromTimezone('Australia/Sydney')).toBe('en')
    })

    it('returns null for empty or invalid timezone', () => {
      expect(detectLocaleFromTimezone(null)).toBeNull()
      expect(detectLocaleFromTimezone('')).toBeNull()
    })
  })

  describe('detectLocaleFromAcceptLanguage', () => {
    it('returns "vi" when Vietnamese is the primary language', () => {
      expect(detectLocaleFromAcceptLanguage('vi-VN,vi;q=0.9,en-US;q=0.8,en;q=0.7')).toBe('vi')
      expect(detectLocaleFromAcceptLanguage('vi,en;q=0.9')).toBe('vi')
      expect(detectLocaleFromAcceptLanguage('vi-VN')).toBe('vi')
    })

    it('returns "en" when English or another language is preferred over Vietnamese', () => {
      expect(detectLocaleFromAcceptLanguage('en-US,en;q=0.9,vi;q=0.5')).toBe('en')
    })

    it('returns "en" for international visitors with non-Vietnamese languages', () => {
      expect(detectLocaleFromAcceptLanguage('en-US,en;q=0.9')).toBe('en')
      expect(detectLocaleFromAcceptLanguage('en-GB,en;q=0.8')).toBe('en')
      expect(detectLocaleFromAcceptLanguage('fr-FR,fr;q=0.9,en;q=0.8')).toBe('en')
      expect(detectLocaleFromAcceptLanguage('ja-JP,ja;q=0.9,en;q=0.8')).toBe('en')
      expect(detectLocaleFromAcceptLanguage('zh-CN,zh;q=0.9,en;q=0.8')).toBe('en')
    })

    it('returns default "vi" when Accept-Language is empty or null', () => {
      expect(detectLocaleFromAcceptLanguage(null)).toBe('vi')
      expect(detectLocaleFromAcceptLanguage('')).toBe('vi')
    })
  })

  describe('detectLocaleFromHeaders', () => {
    it('prioritizes cf-ipcountry header: VN -> vi', () => {
      const headers = new Headers({
        'cf-ipcountry': 'VN',
        'accept-language': 'en-US,en;q=0.9',
      })
      expect(detectLocaleFromHeaders(headers)).toBe('vi')
    })

    it('prioritizes cf-ipcountry header: US -> en even with Vietnamese accept-language', () => {
      const headers = new Headers({
        'cf-ipcountry': 'US',
        'accept-language': 'vi-VN,vi;q=0.9',
      })
      expect(detectLocaleFromHeaders(headers)).toBe('en')
    })

    it('checks x-vercel-ip-country header: VN -> vi', () => {
      const headers = new Headers({
        'x-vercel-ip-country': 'VN',
      })
      expect(detectLocaleFromHeaders(headers)).toBe('vi')
    })

    it('checks x-vercel-ip-country header: SG -> en', () => {
      const headers = new Headers({
        'x-vercel-ip-country': 'SG',
      })
      expect(detectLocaleFromHeaders(headers)).toBe('en')
    })

    it('checks cloudfront-viewer-country header: AU -> en', () => {
      const headers = new Headers({
        'cloudfront-viewer-country': 'AU',
      })
      expect(detectLocaleFromHeaders(headers)).toBe('en')
    })

    it('falls back to accept-language when no country headers present: vi-VN -> vi', () => {
      const headers = new Headers({
        'accept-language': 'vi-VN,vi;q=0.9',
      })
      expect(detectLocaleFromHeaders(headers)).toBe('vi')
    })

    it('falls back to accept-language when no country headers present: en-US -> en', () => {
      const headers = new Headers({
        'accept-language': 'en-US,en;q=0.9',
      })
      expect(detectLocaleFromHeaders(headers)).toBe('en')
    })

    it('falls back to default "vi" when no headers at all', () => {
      const headers = new Headers()
      expect(detectLocaleFromHeaders(headers)).toBe('vi')
    })
  })

  describe('appendOrUpdateCookie', () => {
    it('appends cookie when header is empty', () => {
      expect(appendOrUpdateCookie('', 'stuvin_locale', 'en')).toBe('stuvin_locale=en')
      expect(appendOrUpdateCookie(null, 'stuvin_locale', 'en')).toBe('stuvin_locale=en')
    })

    it('appends cookie when not present in header', () => {
      const res = appendOrUpdateCookie('theme=dark; session=123', 'stuvin_locale', 'vi')
      expect(res).toBe('theme=dark; session=123; stuvin_locale=vi')
    })

    it('updates cookie when already present', () => {
      const res = appendOrUpdateCookie('theme=dark; stuvin_locale=vi; session=123', 'stuvin_locale', 'en')
      expect(res).toBe('theme=dark; stuvin_locale=en; session=123')
    })
  })
})
