import type { Params } from '../data'

export interface Evidence {
  door: 0 | 1
  airRiseCPerMin: number
  tAirC: number
  tAmbC: number
  setpointC: number
  compressorOn: 0 | 1
  currentOffMin: number
  healthScore: number | null
  coolingEfficiency: number
  insulationIndex: number
  duty: number
  tripMin: number
  coreMinusAirC: number
  sensorFault: { probe: string; type: string; confidence: number } | null
}

export type CauseId = 'door' | 'compressor' | 'power' | 'insulation' | 'ambient' | 'sensor' | 'warmLoad' | 'none'

export interface Cause {
  id: CauseId
  label: string
  score: number
  confidence: number
  evidence: string[]
  action: string
}

const LABELS: Record<CauseId, [string, string]> = {
  door: ['Door open', 'Close the door and keep it shut'],
  compressor: ['Compressor failing', 'Book a service now; compare the recovery options in What-if'],
  power: ['Power cut / unit off', 'Restart the unit; keep doors shut'],
  insulation: ['Insulation degraded', 'Inspect door seals and body panels'],
  ambient: ['High ambient load', 'Pre-cool and keep stops short'],
  sensor: ['Sensor fault', 'Replace the probe; rely on the twin estimate meanwhile'],
  warmLoad: ['Overloaded / warm loading', 'Keep airflow clear and check loading temperature'],
  none: ['No fault detected', 'Continue as planned'],
}

export const isWarm = (tAirC: number, setpointC: number, p: Params) =>
  tAirC > setpointC + 2 * p.refrigeration.thermostatBandC

export function rootCause(e: Evidence, p: Params): Cause[] {
  const c = p.rootCause
  const found: Partial<Record<CauseId, { score: number; evidence: string[] }>> = {}
  const add = (id: CauseId, condition: boolean, score: number, evidence: string) => {
    if (!condition) return
    const f = (found[id] ??= { score: 0, evidence: [] })
    f.score = Math.min(1, f.score + score)
    f.evidence.push(evidence)
  }
  // twice the band: a normal off phase ends right at setpoint + band
  const warm = isWarm(e.tAirC, e.setpointC, p)
  const weak = e.healthScore !== null && e.healthScore < p.compressor.healthLow
  const lowCooling = e.coolingEfficiency < p.thresholds.coolingEfficiencyLow
  const busy = e.duty > p.thresholds.dutyHigh
  const hot = e.tAmbC > p.refrigeration.designAmbientC

  add('door', e.door === 1, 0.7, 'door switch open')
  add('door', e.door === 1 && e.airRiseCPerMin > c.doorRiseCPerMin, 0.3, `air rising ${e.airRiseCPerMin.toFixed(1)} °C/min`)
  add('power', e.currentOffMin > c.powerOffMin && warm, 1, `no compressor current for ${e.currentOffMin.toFixed(0)} min while air is warm`)
  add('compressor', weak, 0.7, `compressor health ${e.healthScore?.toFixed(2)} from current spectrum`)
  const early = !weak && e.healthScore !== null && e.healthScore < p.compressor.healthWatch
  add('compressor', early, 0.6, `early wear: compressor health ${e.healthScore?.toFixed(2)}`)
  add('compressor', lowCooling, 0.4, `cooling capacity ${(e.coolingEfficiency * 100).toFixed(0)}% of nominal`)
  add('compressor', (weak || lowCooling) && busy, 0.1, `duty cycle ${(e.duty * 100).toFixed(0)}%`)
  add('compressor', busy && warm && e.compressorOn === 1 && e.airRiseCPerMin > 0, 0.4, 'air rising with compressor running')
  add(
    'insulation',
    e.insulationIndex > p.thresholds.insulationIndexDegraded && !e.door && !weak,
    0.85,
    `heat leak ${e.insulationIndex.toFixed(2)}× the healthy baseline`,
  )
  add('ambient', hot && !weak, 0.6, `ambient ${e.tAmbC.toFixed(0)} °C above design ${p.refrigeration.designAmbientC} °C`)
  add('ambient', hot && !weak && busy, 0.4, `duty cycle ${(e.duty * 100).toFixed(0)}%`)
  add('sensor', !!e.sensorFault, e.sensorFault?.confidence ?? 0, `${e.sensorFault?.probe} ${e.sensorFault?.type}`)
  add(
    'warmLoad',
    e.tripMin < c.warmLoadWindowMin && e.coreMinusAirC > c.warmLoadDeltaC,
    0.8,
    `cargo ${e.coreMinusAirC.toFixed(1)} °C warmer than air at trip start`,
  )

  const top = Math.max(0, ...Object.values(found).map((f) => f.score))
  found.none = { score: 1 - top, evidence: top ? [] : ['all signals within limits'] }
  // only causes with evidence compete; softmax turns their scores into confidences
  const causes = (Object.keys(found) as CauseId[]).map((id) => ({ id, ...found[id]!, weight: Math.exp(found[id]!.score / c.softmaxT) }))
  const total = causes.reduce((s, x) => s + x.weight, 0)
  return causes
    .map(({ weight, ...x }) => ({ ...x, label: LABELS[x.id][0], action: LABELS[x.id][1], confidence: weight / total }))
    .sort((a, b) => b.confidence - a.confidence)
}
