export interface WebchatSettings {
  widgetColor: string
  greetingText: string
  isEnabled: boolean
}

const DEFAULT_SETTINGS: WebchatSettings = {
  widgetColor: '#4F46E5',
  greetingText: 'Xin chào! Hãy để lại thông tin để studio liên hệ tư vấn cho bạn.',
  isEnabled: false,
}

export function getWebchatSettings(organizationSettings: unknown): WebchatSettings {
  if (!organizationSettings || typeof organizationSettings !== 'object' || Array.isArray(organizationSettings)) {
    return DEFAULT_SETTINGS
  }

  const webchat = (organizationSettings as Record<string, unknown>).webchat
  if (!webchat || typeof webchat !== 'object' || Array.isArray(webchat)) {
    return DEFAULT_SETTINGS
  }

  const config = webchat as Record<string, unknown>
  return {
    widgetColor: typeof config.widgetColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(config.widgetColor)
      ? config.widgetColor
      : DEFAULT_SETTINGS.widgetColor,
    greetingText: typeof config.greetingText === 'string' && config.greetingText.trim().length > 0
      ? config.greetingText.slice(0, 500)
      : DEFAULT_SETTINGS.greetingText,
    isEnabled: config.isEnabled === true,
  }
}
