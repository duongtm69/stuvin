export async function getInitialURL(): Promise<string | null> {
  return null
}

export function addEventListener(_type: string, _handler: (event: { url: string }) => void) {
  return {
    remove: () => {},
  }
}
