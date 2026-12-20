import type { SensorMessage } from '../types'

export type DataOrigin = SensorMessage['source']
export const ORIGIN_LABEL: Record<DataOrigin, string> = { synthetic: 'Synthetic data', esp32: 'Live sensor data' }

/** [minutes into trip, core °C, σ °C, worst RSL days, active alert ids, where the data came from] */
export type PassportRecord = [number, number, number, number, string, DataOrigin]

export interface PassportEntry {
  record: PassportRecord
  hash: string
}

const GENESIS = '0'

export async function hashRecord(prevHash: string, record: PassportRecord): Promise<string> {
  const data = new TextEncoder().encode(prevHash + JSON.stringify(record))
  const digest = await crypto.subtle.digest('SHA-256', data)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

export async function buildChain(records: PassportRecord[]): Promise<PassportEntry[]> {
  const chain: PassportEntry[] = []
  for (const record of records) chain.push({ record, hash: await hashRecord(chain.at(-1)?.hash ?? GENESIS, record) })
  return chain
}

/** index of the first entry whose hash no longer matches, or -1 when the chain is intact */
export async function firstBroken(chain: PassportEntry[]): Promise<number> {
  const rebuilt = await buildChain(chain.map((e) => e.record))
  return chain.findIndex((e, i) => e.hash !== rebuilt[i]!.hash)
}

/** What the QR code carries: a pointer to the record, not the record itself, so its size does not grow with the trip. */
export interface QrPayload {
  tripId: string
  latestHash: string
  recordCount: number
  source: DataOrigin
}

export const encodeQr = (p: QrPayload) => btoa(JSON.stringify(p)).replace(/\+/g, '-').replace(/\//g, '_')

/** the link is outside input: check its shape before using it */
export function decodeQr(encoded: string): QrPayload | null {
  try {
    const p = JSON.parse(atob(encoded.replace(/-/g, '+').replace(/_/g, '/'))) as QrPayload
    const ok =
      typeof p.tripId === 'string' &&
      /^[0-9a-f]{64}$/.test(p.latestHash) &&
      Number.isInteger(p.recordCount) &&
      p.recordCount > 0 &&
      Object.hasOwn(ORIGIN_LABEL, p.source)
    return ok ? p : null
  } catch {
    return null
  }
}
