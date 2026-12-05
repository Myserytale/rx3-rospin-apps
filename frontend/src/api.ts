import { API_BASE_URL } from './config'
import type { RiskMapData } from './types'

async function get<T>(path: string): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`)
  if (!response.ok) {
    const detail = await response.json().then((body) => body.detail).catch(() => response.statusText)
    throw new Error(`${response.status}: ${detail}`)
  }
  return response.json() as Promise<T>
}

export const getRiskMap = () => get<RiskMapData>('/api/risk-map')
export const getBackendVersion = () => get<{ version: string }>('/health').then((h) => h.version)
