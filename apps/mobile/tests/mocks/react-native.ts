export const Platform = {
  OS: 'ios',
  select: (objs: Record<string, unknown>) => objs.ios ?? objs.default,
}

export const StatusBar = {
  currentHeight: 44,
}

export const StyleSheet = {
  create: (styles: Record<string, unknown>) => styles,
}

export const useColorScheme = () => 'light'
export const PixelRatio = { get: () => 3 }
export const useWindowDimensions = () => ({ width: 390, height: 844, scale: PixelRatio.get(), fontScale: 1 })

export const View = 'View'
export const Text = 'Text'
export const Pressable = 'Pressable'
export const ScrollView = 'ScrollView'
export const FlatList = 'FlatList'
export const TextInput = 'TextInput'
export const ActivityIndicator = 'ActivityIndicator'
// Declared presentation adapter only; native dialogs and button interactions require a device gate.
export const alertCallsForTest: unknown[][] = []
export const Alert = { alert: (...args: unknown[]) => { alertCallsForTest.push(args) } }

// Explicit Node host doubles for lifecycle events; no device/OS behavior is certified here.
const appStateListeners = new Map<string, Set<(state: string) => void>>()
export const AppState = {
  currentState: 'active',
  addEventListener: (event: string, listener: (state: string) => void) => {
    const listeners = appStateListeners.get(event) ?? new Set<(state: string) => void>()
    listeners.add(listener); appStateListeners.set(event, listeners)
    return { remove: () => { listeners.delete(listener) } }
  },
}
export function emitAppStateForTest(state: string) {
  AppState.currentState = state
  for (const listener of appStateListeners.get('change') ?? []) listener(state)
}
export function emitAppFocusForTest(focused: boolean) {
  for (const listener of appStateListeners.get(focused ? 'focus' : 'blur') ?? []) listener(AppState.currentState)
}
export const BackHandler = { addEventListener: (_event: string, _listener: () => boolean) => ({ remove() {} }) }
