import type { Product } from '../types'

export interface ShelfState {
  /** fraction of life used, at the estimate, −2σ and +2σ */
  used: [number, number, number]
  kAvg: number
  freezeMin: number
  chillMin: number
}

export const initShelf = (): ShelfState => ({ used: [0, 0, 0], kAvg: 1, freezeMin: 0, chillMin: 0 })

export function rate(product: Product, tCoreC: number): number {
  let k = product.q10 ** ((Math.max(tCoreC, product.tRefC) - product.tRefC) / 10)
  if (product.chillLimitC !== undefined && tCoreC < product.chillLimitC)
    k += (product.chillPenaltyPerC ?? 0) * (product.chillLimitC - tCoreC)
  return k
}

export function updateShelf(
  s: ShelfState,
  product: Product,
  tCoreC: number,
  sigmaC: number,
  dtS: number,
  kAverageS: number,
): ShelfState {
  const temps = [tCoreC, tCoreC - 2 * sigmaC, tCoreC + 2 * sigmaC]
  const life = product.shelfLifeRefDays * 86400
  const alpha = Math.min(1, dtS / kAverageS)
  return {
    used: temps.map((t, i) => s.used[i]! + (rate(product, t) * dtS) / life) as [number, number, number],
    kAvg: s.kAvg + alpha * (rate(product, tCoreC) - s.kAvg),
    freezeMin: s.freezeMin + (product.freezeLimitC !== undefined && tCoreC < product.freezeLimitC ? dtS / 60 : 0),
    chillMin: s.chillMin + (product.chillLimitC !== undefined && tCoreC < product.chillLimitC ? dtS / 60 : 0),
  }
}

export const rslDays = (used: number, k: number, product: Product) =>
  (Math.max(0, 1 - used) * product.shelfLifeRefDays) / k

export interface ShelfReport {
  rslDays: number
  rslLoDays: number
  rslHiDays: number
  risk: 'Low' | 'Med' | 'High'
  potencyAtRisk: boolean
  freezeMin: number
  chillMin: number
}

export function shelfReport(s: ShelfState, product: Product, tCoreC: number, sigmaC: number): ShelfReport {
  const rsl = rslDays(s.used[0], s.kAvg, product)
  // evaluate the ±2σ temperatures with the same averaging, scaled by their rate relative to now
  const atOffset = (i: 1 | 2, dT: number) =>
    rslDays(s.used[i], (s.kAvg * rate(product, tCoreC + dT)) / rate(product, tCoreC), product)
  const range = [rsl, atOffset(1, -2 * sigmaC), atOffset(2, 2 * sigmaC)]
  const potencyAtRisk = product.freezeToleranceMin !== undefined && s.freezeMin > product.freezeToleranceMin
  const kNow = rate(product, tCoreC)
  const outside = tCoreC < product.minC || tCoreC > product.maxC
  return {
    rslDays: rsl,
    rslLoDays: Math.min(...range),
    rslHiDays: Math.max(...range),
    risk: potencyAtRisk || (outside && kNow > 1.3) ? 'High' : outside || kNow > 1.15 || s.freezeMin > 0 ? 'Med' : 'Low',
    potencyAtRisk,
    freezeMin: s.freezeMin,
    chillMin: s.chillMin,
  }
}
