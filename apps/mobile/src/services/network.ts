/**
 * Network Connectivity and Poor Network Service for STUVIN Mobile App
 */

type NetworkListener = (isOnline: boolean) => void

export class NetworkService {
  private static instance: NetworkService
  private isOnline = true
  private isPoorNetwork = false
  private listeners: Set<NetworkListener> = new Set()

  static getInstance(): NetworkService {
    if (!this.instance) {
      this.instance = new NetworkService()
    }
    return this.instance
  }

  getIsOnline(): boolean {
    return this.isOnline
  }

  getIsPoorNetwork(): boolean {
    return this.isPoorNetwork
  }

  setIsOnline(online: boolean): void {
    if (this.isOnline !== online) {
      this.isOnline = online
      this.notify()
    }
  }

  setIsPoorNetwork(poor: boolean): void {
    this.isPoorNetwork = poor
  }

  subscribe(listener: NetworkListener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener(this.isOnline)
    }
  }
}

export const networkService = NetworkService.getInstance()
