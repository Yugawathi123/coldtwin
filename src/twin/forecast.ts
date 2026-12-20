import { predict, sigmaAir, sigmaCore, type Estimate } from './estimator'
import type { TwinModel } from './model'

export interface Plan {
  tAmbC: number
  door: 0 | 1
  /** false while the unit has no power */
  unitAvailable: boolean
  setpointC: number
}

export interface ForecastPoint {
  tMin: number
  tAir: number
  tCore: number
  sigmaAir: number
  sigmaCore: number
}

/** Run the twin model forward with its thermostat. One point per minute, starting at minute 0. */
export function forecast(
  start: Estimate,
  model: TwinModel,
  ts: number,
  compressorOn: 0 | 1,
  plan: (tMin: number) => Plan,
  horizonMin = model.p.forecast.horizonMin,
  stepS = model.p.forecast.stepS,
): ForecastPoint[] {
  const band = model.p.refrigeration.thermostatBandC
  let e = start
  let on = compressorOn
  const point = (tMin: number): ForecastPoint => ({
    tMin,
    tAir: e.tAir,
    tCore: e.tCore,
    sigmaAir: sigmaAir(e, model.p),
    sigmaCore: sigmaCore(e, model.p),
  })
  const points = [point(0)]
  for (let s = stepS; s <= horizonMin * 60; s += stepS) {
    const now = plan(s / 60)
    if (!now.unitAvailable) on = 0
    else if (e.tAir > now.setpointC + band) on = 1
    else if (e.tAir < now.setpointC - band) on = 0
    e = predict(e, { ts: ts + s, tAmbC: now.tAmbC, door: now.door, compressorOn: on }, model, stepS)
    if (s % 60 === 0) points.push(point(s / 60))
  }
  return points
}

export function normalCdf(z: number): number {
  const t = 1 / (1 + 0.2316419 * Math.abs(z))
  const tail =
    0.3989423 * Math.exp((-z * z) / 2) * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))))
  return z > 0 ? 1 - tail : tail
}

/** highest probability over the horizon of the core being outside [minC, maxC], and when the mean first leaves */
export function excursion(points: ForecastPoint[], minC: number, maxC: number) {
  let probability = 0
  let etaMin: number | null = null
  for (const pt of points) {
    const s = Math.max(pt.sigmaCore, 1e-6)
    probability = Math.max(probability, normalCdf((pt.tCore - maxC) / s) + normalCdf((minC - pt.tCore) / s))
    if (etaMin === null && (pt.tCore > maxC || pt.tCore < minC)) etaMin = pt.tMin
  }
  return { probability: Math.min(1, probability), etaMin }
}
