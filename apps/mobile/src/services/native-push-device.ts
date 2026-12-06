import { Platform } from 'react-native'
import Constants from 'expo-constants'

export interface NativePushRegistration {
  granted: boolean
  token?: string
  platform: 'IOS' | 'ANDROID'
  appVersion: string
  deviceModel?: string
  osVersion?: string
}

/** Only the native SDK and Expo may issue a device registration token. */
export async function requestNativePushRegistration(appVersion?: string): Promise<NativePushRegistration> {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') throw new Error('Thông báo đẩy cần ứng dụng iOS hoặc Android.')
  const projectId = process.env.EXPO_PUBLIC_EAS_PROJECT_ID?.trim() || Constants.easConfig?.projectId || Constants.expoConfig?.extra?.eas?.projectId
  if (typeof projectId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(projectId)) throw new Error('STUVIN chưa cấu hình dự án thông báo đẩy. Vui lòng liên hệ hỗ trợ.')
  const version = appVersion ?? Constants.expoConfig?.version
  if (!version) throw new Error('Không xác định được phiên bản ứng dụng STUVIN.')
  const [notifications, device] = await Promise.all([import('expo-notifications'), import('expo-device')])
  if (!device.isDevice) throw new Error('Vui lòng kiểm tra thông báo đẩy trên thiết bị thật.')
  if (Platform.OS === 'android') await notifications.setNotificationChannelAsync('default', { name: 'STUVIN', importance: notifications.AndroidImportance.DEFAULT })
  let permission = await notifications.getPermissionsAsync()
  if (!permission.granted && permission.ios?.status !== notifications.IosAuthorizationStatus.PROVISIONAL && permission.canAskAgain) permission = await notifications.requestPermissionsAsync()
  const result: NativePushRegistration = { granted: permission.granted || permission.ios?.status === notifications.IosAuthorizationStatus.PROVISIONAL, platform: Platform.OS === 'ios' ? 'IOS' : 'ANDROID', appVersion: version, ...(device.modelName ? { deviceModel: device.modelName } : {}), ...(device.osVersion ? { osVersion: device.osVersion } : {}) }
  if (!result.granted) return result
  try {
    const token = (await notifications.getExpoPushTokenAsync({ projectId })).data
    if (!/^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$/.test(token)) throw new Error('Invalid provider token')
    return { ...result, token }
  } catch {
    // SDK errors can contain device/provider credentials. Show a fixed error to users.
    throw new Error('Không thể lấy địa chỉ nhận thông báo. Kiểm tra kết nối rồi thử lại.')
  }
}
