/** Device permission/token and server registration are separate, verified steps. */
import * as SecureStore from 'expo-secure-store'
import { z } from 'zod'
import { getApiClient } from './api'
import { authService } from './auth'
import { tenantService } from './tenant'
import { requestNativePushRegistration } from './native-push-device'

export interface PushRegistrationResult { granted: boolean; registered: boolean; installationId?: string }
const bindingSchema = z.object({ installationId: z.string().min(1), userId: z.string().min(1) })
type Binding = z.infer<typeof bindingSchema>
const registrySchema = z.object({ current: bindingSchema.nullable(), pending: z.array(bindingSchema) })
const registryKey = 'stuvin_secure_push_registry'

export class PushNotificationService {
  private static instance: PushNotificationService
  private current: Binding | null = null
  private activeTokenUserId: string | null = null
  private permissionGranted = false
  private pending = new Map<string, Binding>()
  private registration: { generation: number; operation: Promise<PushRegistrationResult> } | null = null
  private stateMutation: Promise<void> = Promise.resolve()

  static getInstance() { return this.instance ??= new PushNotificationService() }
  isPermissionGranted() { return this.permissionGranted }
  getActiveTokenUserId() { return this.activeTokenUserId }

  setInstallationForTest(installationId: string | null): void {
    if (process.env.NODE_ENV !== 'test') throw new Error('Test installations are only available in tests')
    this.current = installationId ? { installationId, userId: authService.getCurrentUser()?.id ?? 'isolated-test-user' } : null
    this.permissionGranted = Boolean(installationId)
  }

  private async updateState(action: () => Promise<void>) {
    const operation = this.stateMutation.then(action)
    this.stateMutation = operation.catch(() => {})
    return operation
  }

  private async readRegistry() {
    if (!await SecureStore.isAvailableAsync()) throw new Error('Không thể truy cập kho lưu trữ bảo mật của thiết bị.')
    const stored = await SecureStore.getItemAsync(registryKey)
    if (!stored) return
    const parsed = registrySchema.parse(JSON.parse(stored))
    if (!this.current) this.current = parsed.current
    for (const binding of parsed.pending) this.pending.set(binding.installationId, binding)
  }

  private async persistRegistry() {
    await SecureStore.setItemAsync(registryKey, JSON.stringify({ current: this.current, pending: [...this.pending.values()] }), { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY })
  }

  async requestPermissionAndRegister(appVersion?: string): Promise<PushRegistrationResult> {
    const generation = authService.getActiveGeneration()
    if (this.registration) {
      if (this.registration.generation === generation) return this.registration.operation
      await this.registration.operation.catch(() => {})
      return this.requestPermissionAndRegister(appVersion)
    }
    const operation = this.register(appVersion, generation).finally(() => { if (this.registration?.operation === operation) this.registration = null })
    this.registration = { generation, operation }
    return operation
  }

  private async register(appVersion: string | undefined, generation: number): Promise<PushRegistrationResult> {
    const user = authService.getCurrentUser(), studio = tenantService.getCurrentOrganization()
    if (!user || !studio || !tenantService.isPermittedTenant(studio.id)) throw new Error('Vui lòng chọn studio đã liên kết trước khi bật thông báo.')
    const valid = () => authService.getActiveGeneration() === generation && authService.getCurrentUser()?.id === user.id && authService.getActiveTenantId() === studio.id
    const device = await requestNativePushRegistration(appVersion)
    if (!valid()) return { granted: device.granted, registered: false }
    this.permissionGranted = device.granted
    if (!device.granted || !device.token) return { granted: device.granted, registered: false }
    await this.flushPendingRevocations()
    if (!valid()) return { granted: device.granted, registered: false }
    const api = getApiClient()
    let installationId = ''
    await this.updateState(async () => {
      await this.readRegistry()
      if (this.current?.userId !== user.id && this.current) { this.pending.set(this.current.installationId, this.current); this.current = null }
      installationId = this.current?.installationId ?? ''
      await this.persistRegistry()
    })
    if (!valid()) return { granted: true, registered: false }
    try {
      const result = await api.mobile.registerInstallation({ platform: device.platform, appVersion: device.appVersion, ...(installationId ? { installationId } : {}), ...(device.deviceModel ? { deviceModel: device.deviceModel } : {}), ...(device.osVersion ? { osVersion: device.osVersion } : {}) })
      if (!result.installation?.id || result.installation.status !== 'ACTIVE') throw new Error('Invalid installation response')
      installationId = result.installation.id
      await this.updateState(async () => {
        const binding = { installationId, userId: user.id }
        if (valid()) this.current = binding
        else this.pending.set(installationId, binding)
        await this.persistRegistry()
      })
      if (!valid()) return { granted: true, registered: false }
      const subscribed = await api.mobile.registerPushSubscription({ installationId, providerToken: device.token, provider: 'EXPO_PUSH' })
      if (!subscribed.subscription?.id || subscribed.subscription.status !== 'ACTIVE') throw new Error('Invalid subscription response')
      if (!valid()) { await this.updateState(async () => { this.pending.set(installationId, { installationId, userId: user.id }); await this.persistRegistry() }); return { granted: true, registered: false } }
      this.activeTokenUserId = user.id
      return { granted: true, registered: true, installationId }
    } catch {
      this.activeTokenUserId = null
      throw new Error('Chưa đăng ký được thông báo với STUVIN. Vui lòng thử lại.')
    }
  }

  async revokeCurrentInstallation(): Promise<void> {
    this.permissionGranted = false; this.activeTokenUserId = null
    await this.updateState(async () => {
      await this.readRegistry()
      if (this.current) { this.pending.set(this.current.installationId, this.current); this.current = null }
      await this.persistRegistry()
    })
    await this.flushPendingRevocations()
  }

  async flushPendingRevocations(): Promise<void> {
    const userId = authService.getCurrentUser()?.id
    if (!userId) return
    await this.updateState(async () => {
      await this.readRegistry()
      for (const binding of this.pending.values()) {
        if (binding.userId !== userId) continue
        try {
          const response = await getApiClient().mobile.revokeInstallation(binding.installationId, { timeoutMs: 1500 })
          if (response.success) this.pending.delete(binding.installationId)
        } catch { /* Keep the owning user's revocation until the server confirms it. */ }
      }
      await this.persistRegistry()
    })
  }
}

export const pushNotificationService = PushNotificationService.getInstance()
