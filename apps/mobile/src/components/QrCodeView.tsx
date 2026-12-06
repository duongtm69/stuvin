import { useMemo, useState } from 'react'
import { View, Text, StyleSheet, PixelRatio } from 'react-native'
import { Image } from 'expo-image'
import { encodeQrImage } from '../services/qr-image'

export interface QrCodeViewProps {
  value: string
  size?: number | undefined
  maxSize?: number | undefined
  isDarkMode?: boolean | undefined
}

export function QrCodeView({ value, size = 200, maxSize = size, isDarkMode = false }: QrCodeViewProps) {
  const image = useMemo(() => { try { return encodeQrImage(value) } catch { return null } }, [value])
  if (!image) return <Text accessibilityRole="alert" style={styles.error}>Không thể tạo mã QR. Vui lòng làm mới mã hoặc liên hệ studio.</Text>
  const ratio = PixelRatio.get(), extent = image.modules + image.quietZone * 2
  const borderPixels = Math.ceil(2 * ratio)
  const framePixels = Math.min(Math.max(Math.ceil(size * ratio), extent * 3 + borderPixels), Math.floor(maxSize * ratio))
  const modulePixels = Math.floor((framePixels - borderPixels) / extent)
  if (!Number.isFinite(ratio) || ratio <= 0 || !Number.isFinite(framePixels) || modulePixels < 3)
    return <Text accessibilityRole="alert" style={styles.error}>Không đủ không gian để hiển thị mã rõ nét. Vui lòng xoay màn hình hoặc mở lại mã.</Text>
  const frameSize = framePixels / ratio, imageSize = extent * modulePixels / ratio
  return <QrImage key={`${image.uri}:${frameSize}:${imageSize}`} uri={image.uri} size={frameSize} imageSize={imageSize} isDarkMode={isDarkMode} />
}

function QrImage({ uri, size, imageSize, isDarkMode }: { uri: string; size: number; imageSize: number; isDarkMode: boolean }) {
  const [failed, setFailed] = useState(false)
  return <View style={[styles.container, { width: size, height: size, borderColor: isDarkMode ? '#818cf8' : '#4f46e5' }]}>
    {failed ? <Text accessibilityRole="alert" style={styles.error}>Chưa hiển thị được mã QR. Vui lòng làm mới mã.</Text>
      : <Image source={{ uri }} cachePolicy="none" contentFit="contain" accessible accessibilityLabel="Mã check-in"
        style={{ width: imageSize, height: imageSize, backgroundColor: '#fff' }} onError={() => setFailed(true)} />}
  </View>
}

const styles = StyleSheet.create({
  container: { backgroundColor: '#fff', borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  error: { color: '#9f1239', fontSize: 16, lineHeight: 24, textAlign: 'center', padding: 8 },
})
