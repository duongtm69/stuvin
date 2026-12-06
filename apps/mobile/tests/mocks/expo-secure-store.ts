const memoryStore = new Map<string, string>()
export function clearSecureStoreForTest() { memoryStore.clear() }

export async function isAvailableAsync(): Promise<boolean> {
  return true
}

export async function getItemAsync(key: string): Promise<string | null> {
  return memoryStore.get(key) ?? null
}

export async function setItemAsync(key: string, value: string): Promise<void> {
  memoryStore.set(key, value)
}

export async function deleteItemAsync(key: string): Promise<void> {
  memoryStore.delete(key)
}
