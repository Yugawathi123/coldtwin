import type { Params } from '../data'
import type { SensorFaultMode } from '../types'

export interface ProbeHealth {
  status: 'ok' | 'suspect' | 'faulty'
  type: SensorFaultMode | null
  confidence: number
  nulls: number
  recent: { value: number; predictedStepC: number }[]
  spikes: number[]
  cusumHi: number
  cusumLo: number
  cusumSinceTs: number
  /** drift cannot clear itself: latched until the twin is reset */
  drifted: boolean
}

export const initProbeHealth = (): ProbeHealth => ({
  status: 'ok',
  type: null,
  confidence: 1,
  nulls: 0,
  recent: [],
  spikes: [],
  cusumHi: 0,
  cusumLo: 0,
  cusumSinceTs: 0,
  drifted: false,
})

export interface ProbeSample {
  ts: number
  value: number | null
  /** normalised innovation, for spike detection */
  z: number
  /** evidence for the drift CUSUM, or null when this sample carries none */
  driftZ: number | null
  /** how much the model moved in this step */
  predictedStepC: number
}

export function updateProbe(h: ProbeHealth, s: ProbeSample, p: Params): ProbeHealth {
  const c = p.sensorHealth
  const spikes = h.spikes.filter((t) => s.ts - t < c.spikeMemoryS)
  if (s.value === null) {
    const nulls = h.nulls + 1
    const lost = nulls > c.dropoutSamples
    return { ...h, spikes, nulls, status: lost ? 'faulty' : 'suspect', type: 'dropout', confidence: lost ? 0.99 : 0.5 }
  }
  const spiking = Math.abs(s.z) > c.spikeZ
  // a single jump is a spike; do not let it poison the stuck or drift statistics
  const recent = spiking ? h.recent : [...h.recent, { value: s.value, predictedStepC: s.predictedStepC }].slice(-c.stuckSamples)
  if (spiking) spikes.push(s.ts)

  let { cusumHi, cusumLo, cusumSinceTs, drifted } = h
  if (s.driftZ !== null && !spiking) {
    const z = Math.max(-c.spikeZ, Math.min(c.spikeZ, s.driftZ))
    const wasZero = cusumHi === 0 && cusumLo === 0
    cusumHi = Math.max(0, cusumHi + z - c.cusumSlack)
    cusumLo = Math.max(0, cusumLo - z - c.cusumSlack)
    if (wasZero) cusumSinceTs = s.ts
    const over = Math.max(cusumHi, cusumLo)
    if (over > p.thresholds.cusumH && s.ts - cusumSinceTs >= c.driftMinS) drifted = true
    // cap so the statistic can fall back after a transient
    cusumHi = Math.min(cusumHi, 4 * p.thresholds.cusumH)
    cusumLo = Math.min(cusumLo, 4 * p.thresholds.cusumH)
  }

  const stuck =
    recent.length === c.stuckSamples &&
    recent.every((r) => r.value === recent[0]!.value) &&
    recent.reduce((sum, r) => sum + r.predictedStepC, 0) > c.stuckPredictedChangeC

  const next = { ...h, nulls: 0, recent, spikes, cusumHi, cusumLo, cusumSinceTs, drifted }
  if (stuck) return { ...next, status: 'faulty', type: 'stuck', confidence: 0.95 }
  if (drifted) return { ...next, status: 'faulty', type: 'drift', confidence: 0.9 }
  if (spikes.length >= c.spikeFaultyCount) return { ...next, status: 'faulty', type: 'spike', confidence: 0.9 }
  if (spiking) return { ...next, status: 'suspect', type: 'spike', confidence: 0.7 }
  return { ...next, status: 'ok', type: null, confidence: 1 - Math.min(0.5, Math.max(cusumHi, cusumLo) / (4 * p.thresholds.cusumH)) }
}

/**
 * The thermostat switches on the unit's own sensor at setpoint ± band. At a switch, our return-air
 * probe should read that value; the difference is its bias.
 */
export function switchResidualZ(
  was: 0 | 1,
  now: 0 | 1,
  tAirC: number,
  setpointC: number,
  p: Params,
): number | null {
  if (was === now) return null
  const band = p.refrigeration.thermostatBandC
  return (tAirC - (setpointC + (now ? band : -band))) / p.sensorHealth.switchSigmaC
}
