import type { CSSProperties } from 'react'

type BrandActionStyle = CSSProperties & Record<'--brand-primary' | '--brand-action-bg' | '--brand-action-hover' | '--brand-action-text', string>

/** Keep the studio's color while choosing readable solid-button text and hover colors. */
export function getBrandActionStyles(color: string | null | undefined): BrandActionStyle | undefined {
  if (!color || !/^#[0-9a-fA-F]{6}$/.test(color)) return undefined
  const channels = [1, 3, 5].map(offset => Number.parseInt(color.slice(offset, offset + 2), 16))
  const linear = channels.map(channel => {
    const value = channel / 255
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
  })
  const luminance = linear[0]! * 0.2126 + linear[1]! * 0.7152 + linear[2]! * 0.0722
  const white = 1.05 / (luminance + 0.05) >= (luminance + 0.05) / 0.05
  const hover = channels.map(channel => Math.round(white ? channel * 0.9 : channel + (255 - channel) * 0.1))
  return {
    '--brand-primary': color,
    '--brand-action-bg': color,
    '--brand-action-hover': '#' + hover.map(channel => channel.toString(16).padStart(2, '0')).join(''),
    '--brand-action-text': white ? '#FFFFFF' : '#000000',
  }
}
