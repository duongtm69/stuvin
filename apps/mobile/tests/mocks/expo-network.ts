// Explicit connectivity event adapter for Node render tests, never loaded by the application build.
type State = { isConnected?: boolean; isInternetReachable?: boolean }
const listeners = new Set<(state: State) => void>()
let current: State = { isConnected: true, isInternetReachable: true }
export async function getNetworkStateAsync() { return current }
export function addNetworkStateListener(listener: (state: State) => void) {
  listeners.add(listener)
  return { remove: () => { listeners.delete(listener) } }
}
export function emitNetworkForTest(state: State) {
  current = state
  for (const listener of listeners) listener(state)
}
