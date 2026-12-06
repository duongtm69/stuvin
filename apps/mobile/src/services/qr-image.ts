import { create } from 'qrcode'

/** UTF-8 byte mode avoids Buffer/TextEncoder dependencies in the Hermes runtime. */
function utf8(value: string): Uint8ClampedArray {
  const escaped = encodeURIComponent(value), bytes: number[] = []
  for (let index = 0; index < escaped.length; index++) {
    if (escaped[index] === '%') { bytes.push(Number.parseInt(escaped.slice(index + 1, index + 3), 16)); index += 2 }
    else bytes.push(escaped.charCodeAt(index))
  }
  return new Uint8ClampedArray(bytes)
}

function asciiBase64(value: string): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  let result = ''
  for (let index = 0; index < value.length; index += 3) {
    const a = value.charCodeAt(index), b = value.charCodeAt(index + 1) || 0, c = value.charCodeAt(index + 2) || 0
    const bits = (a << 16) | (b << 8) | c
    result += alphabet[(bits >>> 18) & 63]! + alphabet[(bits >>> 12) & 63]!
      + (index + 1 < value.length ? alphabet[(bits >>> 6) & 63]! : '=')
      + (index + 2 < value.length ? alphabet[bits & 63]! : '=')
  }
  return result
}

/** Encode the complete payload with error correction and a four-module white quiet zone. */
export function encodeQrImage(value: string): { uri: string; svg: string; modules: number; quietZone: number } {
  if (!value || value.length > 8192) throw new Error('Nội dung mã QR không hợp lệ.')
  const { modules } = create([{ data: utf8(value), mode: 'byte' }], { errorCorrectionLevel: 'M' })
  const quietZone = 4, width = modules.size + 2 * quietZone
  let path = ''
  for (let row = 0; row < modules.size; row++) {
    let column = 0
    while (column < modules.size) {
      if (!modules.get(row, column)) { column++; continue }
      const start = column
      while (column < modules.size && modules.get(row, column)) column++
      path += `M${start + quietZone} ${row + quietZone}h${column - start}v1H${start + quietZone}z`
    }
  }
  // Only numeric coordinates enter the SVG; never interpolate the payload into markup.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${width}" viewBox="0 0 ${width} ${width}" shape-rendering="crispEdges"><rect width="${width}" height="${width}" fill="#fff"/><path d="${path}" fill="#000"/></svg>`
  return { uri: `data:image/svg+xml;base64,${asciiBase64(svg)}`, svg, modules: modules.size, quietZone }
}
