import type { SensorMessage } from '../types'

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const numOrNull = (v: unknown) => v === null || num(v)
const bit = (v: unknown) => v === 0 || v === 1

/** Trust boundary for real hardware: returns null for anything that does not match DATA_SCHEMA. */
export function validateMessage(raw: unknown): SensorMessage | null {
  if (typeof raw !== 'object' || raw === null) return null
  const m = raw as Record<string, unknown>
  const ok =
    m.v === 1 &&
    typeof m.truckId === 'string' &&
    num(m.ts) &&
    numOrNull(m.tAirC) &&
    (m.tCoreC === undefined || numOrNull(m.tCoreC)) &&
    numOrNull(m.tAmbC) &&
    numOrNull(m.rhPct) &&
    bit(m.door) &&
    bit(m.compressorOn) &&
    num(m.currentRmsA) &&
    (m.currentBurst === null || (Array.isArray(m.currentBurst) && m.currentBurst.length === 1024 && m.currentBurst.every(num))) &&
    numOrNull(m.lat) &&
    numOrNull(m.lon) &&
    numOrNull(m.speedKmh) &&
    num(m.setpointC) &&
    (m.source === 'synthetic' || m.source === 'esp32')
  return ok ? (raw as SensorMessage) : null
}
