import { describe, expect, it } from 'vitest'
import { getBrandActionStyles } from '../lib/brand-action-colors'

function contrast(foreground: string, background: string) {
  const luminance = (hex: string) => [0.2126, 0.7152, 0.0722].reduce((sum, weight, index) => {
    const value = Number.parseInt(hex.slice(1 + index * 2, 3 + index * 2), 16) / 255
    return sum + weight * (value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4)
  }, 0)
  const a = luminance(foreground), b = luminance(background)
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

describe('STUVIN studio action colors', () => {
  it('retains the studio color instead of replacing it with the default brand', () => {
    expect(getBrandActionStyles('#12aB34')).toMatchObject({ '--brand-primary': '#12aB34', '--brand-action-bg': '#12aB34' })
    expect(getBrandActionStyles('#000000')?.['--brand-action-text']).toBe('#FFFFFF')
    expect(getBrandActionStyles('#FFFFFF')?.['--brand-action-text']).toBe('#000000')
  })
  it('keeps normal and hover solid actions above WCAG AA across a representative RGB cube', () => {
    // Includes bright, dark and threshold grays; hover must not reduce legibility.
    for (let red = 0; red <= 255; red += 17) for (let green = 0; green <= 255; green += 17) for (let blue = 0; blue <= 255; blue += 17) {
      const color = '#' + [red, green, blue].map(value => value.toString(16).padStart(2, '0')).join('')
      const styles = getBrandActionStyles(color)!
      const normal = contrast(styles['--brand-action-text'], styles['--brand-action-bg'])
      const hover = contrast(styles['--brand-action-text'], styles['--brand-action-hover'])
      expect(normal, color).toBeGreaterThanOrEqual(4.5)
      expect(hover, color).toBeGreaterThanOrEqual(normal)
    }
  })
  it('rejects colors outside the same six-digit hex contract as the branding API', () => {
    for (const color of [undefined, null, '', '#fff', '#FFFFFF00', 'red', '#gggggg', 'var(--brand-primary)', '#FFFFFF; color:red'])
      expect(getBrandActionStyles(color)).toBeUndefined()
  })
})
