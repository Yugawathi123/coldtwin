// Recursive least squares on the air-node energy balance, one sample per window, door closed.
import type { Params } from '../data'
import { capacityDerate, solarW } from '../physics'
import type { Inputs } from './model'

export interface Calibration {
  uaWall: number
  qCoolW: number
  P: [number, number, number]
  windows: number
  acc: { tStart: number; airStart: number; phiUa: number; phiQ: number; other: number; n: number } | null
}

/** start: multiples of the nominal values to begin from, for the stress test */
export function initCalibration(p: Params, start = { uaFactor: 1, qCoolFactor: 1 }): Calibration {
  const c = p.calibration
  return {
    uaWall: p.uaWall0WPerK * start.uaFactor,
    qCoolW: p.refrigeration.qCoolNomW * start.qCoolFactor,
    P: [c.priorSigmaUaWPerK ** 2, 0, c.priorSigmaQCoolW ** 2],
    windows: 0,
    acc: null,
  }
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))

/** one RLS step for y = ua·x1 + qCool·x2 */
export function rls(cal: Calibration, x1: number, x2: number, y: number, p: Params): Calibration {
  const c = p.calibration
  const [p00, p01, p11] = cal.P
  const g0 = p00 * x1 + p01 * x2
  const g1 = p01 * x1 + p11 * x2
  const s = c.residualSigmaW ** 2 + x1 * g0 + x2 * g1
  const err = y - cal.uaWall * x1 - cal.qCoolW * x2
  // forgetting, capped at the prior so poor excitation cannot blow the covariance up
  const n00 = (p00 - (g0 * g0) / s) / c.forgetting
  const n11 = (p11 - (g1 * g1) / s) / c.forgetting
  const k0 = Math.min(1, c.priorSigmaUaWPerK / Math.sqrt(n00))
  const k1 = Math.min(1, c.priorSigmaQCoolW / Math.sqrt(n11))
  return {
    ...cal,
    uaWall: clamp(cal.uaWall + (g0 / s) * err, c.uaBounds[0]! * p.uaWall0WPerK, c.uaBounds[1]! * p.uaWall0WPerK),
    qCoolW: clamp(
      cal.qCoolW + (g1 / s) * err,
      c.qCoolBounds[0]! * p.refrigeration.qCoolNomW,
      c.qCoolBounds[1]! * p.refrigeration.qCoolNomW,
    ),
    P: [n00 * k0 * k0, ((p01 - (g0 * g1) / s) / c.forgetting) * k0 * k1, n11 * k1 * k1],
    windows: cal.windows + 1,
  }
}

export function calibrate(cal: Calibration, u: Inputs, tAir: number | null, tCore: number, dtS: number, p: Params): Calibration {
  if (u.door || tAir === null) return { ...cal, acc: null }
  const acc = cal.acc
  if (!acc) return { ...cal, acc: { tStart: u.ts, airStart: tAir, phiUa: 0, phiQ: 0, other: 0, n: 0 } }
  const next = {
    ...acc,
    phiUa: acc.phiUa + (u.tAmbC - tAir),
    phiQ: acc.phiQ - (u.compressorOn ? capacityDerate(u.tAmbC, p) : 0),
    other: acc.other + p.hAWPerK * (tCore - tAir) + solarW(u.ts, p),
    n: acc.n + 1,
  }
  const span = u.ts - acc.tStart
  if (span < p.calibration.windowS || dtS <= 0) return { ...cal, acc: next }
  const y = (p.airNode.CaJPerK * (tAir - acc.airStart)) / span - next.other / next.n
  return {
    ...rls(cal, next.phiUa / next.n, next.phiQ / next.n, y, p),
    acc: { tStart: u.ts, airStart: tAir, phiUa: 0, phiQ: 0, other: 0, n: 0 },
  }
}

/** ratios are reported as 1 until there is enough data to judge */
export function indices(cal: Calibration, p: Params) {
  const ready = cal.windows >= p.calibration.minWindows
  // fitted: the trip's own data has clearly narrowed the starting uncertainty (forgetting keeps it from shrinking further)
  const fitted = (variance: number, priorSigma: number) => ready && Math.sqrt(variance) < priorSigma * p.calibration.fittedSigmaRatio
  return {
    insulationIndex: ready ? cal.uaWall / p.uaWall0WPerK : 1,
    coolingEfficiency: ready ? cal.qCoolW / p.refrigeration.qCoolNomW : 1,
    insulationFitted: fitted(cal.P[0], p.calibration.priorSigmaUaWPerK),
    coolingFitted: fitted(cal.P[2], p.calibration.priorSigmaQCoolW),
    insulationSigma: Math.sqrt(cal.P[0]) / p.uaWall0WPerK,
    coolingSigma: Math.sqrt(cal.P[2]) / p.refrigeration.qCoolNomW,
  }
}
