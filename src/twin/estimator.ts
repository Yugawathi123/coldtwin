import type { Params } from '../data'
import { derivative, cargoCapacity, type Inputs, type TwinModel } from './model'

/** x = [tAir, tCore]; P is symmetric: [p00, p01, p11] */
export interface Estimate {
  tAir: number
  tCore: number
  p00: number
  p01: number
  p11: number
}

export function initEstimate(tAir: number, tCore: number, sigmaC: number): Estimate {
  return { tAir, tCore, p00: sigmaC ** 2, p01: 0, p11: sigmaC ** 2 }
}

export function predict(e: Estimate, u: Inputs, m: TwinModel, dtS: number): Estimate {
  const [dAir, dCore] = derivative(e.tAir, e.tCore, u, m)
  const { p } = m
  const ca = p.airNode.CaJPerK
  const cc = cargoCapacity(m)
  const a = 1 - (dtS * (m.uaWall + p.uaDoorWPerK * u.door + p.hAWPerK)) / ca
  const b = (dtS * p.hAWPerK) / ca
  const c = (dtS * p.hAWPerK) / cc
  const d = 1 - c
  return {
    tAir: e.tAir + dAir * dtS,
    tCore: e.tCore + dCore * dtS,
    p00: a * a * e.p00 + 2 * a * b * e.p01 + b * b * e.p11 + p.estimator.qAirC2PerS * dtS,
    p01: a * c * e.p00 + (a * d + b * c) * e.p01 + b * d * e.p11,
    p11: c * c * e.p00 + 2 * c * d * e.p01 + d * d * e.p11 + p.estimator.qCoreC2PerS * dtS,
  }
}

/** residual and its variance for one probe, before updating */
export function innovation(e: Estimate, probe: 'air' | 'core', measured: number, r: number) {
  const residual = measured - (probe === 'air' ? e.tAir : e.tCore)
  const s = (probe === 'air' ? e.p00 : e.p11) + r
  return { residual, z: residual / Math.sqrt(s) }
}

/** scalar Kalman update; probes are independent so they can be applied one at a time */
export function update(e: Estimate, probe: 'air' | 'core', measured: number, r: number): Estimate {
  const air = probe === 'air'
  const pa = air ? e.p00 : e.p01
  const pc = air ? e.p01 : e.p11
  const s = (air ? e.p00 : e.p11) + r
  const res = measured - (air ? e.tAir : e.tCore)
  return {
    tAir: e.tAir + (pa / s) * res,
    tCore: e.tCore + (pc / s) * res,
    p00: e.p00 - (pa * pa) / s,
    p01: e.p01 - (pa * pc) / s,
    p11: e.p11 - (pc * pc) / s,
  }
}

/** a constant probe bias is invisible to the filter, so it is added to the uncertainty that is reported */
const reported = (variance: number, p: Params) => Math.sqrt(Math.max(0, variance) + p.estimator.probeBiasSigmaC ** 2)
export const sigmaAir = (e: Estimate, p: Params) => reported(e.p00, p)
export const sigmaCore = (e: Estimate, p: Params) => reported(e.p11, p)
