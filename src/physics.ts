// Design formulas known to both the simulator and the twin (MODEL_SPEC section 1).
import type { Params } from './data'

export const capacityDerate = (tAmbC: number, p: Params): number =>
  Math.max(0, 1 - p.refrigeration.deratePerC * Math.max(0, tAmbC - p.refrigeration.derateAboveC))

export function solarW(ts: number, p: Params): number {
  const hour = (ts / 3600 + p.utcOffsetHours) % 24
  const { sunriseHour, sunsetHour } = p.sim
  if (hour <= sunriseHour || hour >= sunsetHour) return 0
  return p.solarGainW * Math.sin((Math.PI * (hour - sunriseHour)) / (sunsetHour - sunriseHour))
}

export function respirationW(cargo: { q10: number; tRefC: number; respirationWPerKg: number; massKg: number }[], tCoreC: number): number {
  return cargo.reduce((q, c) => q + c.respirationWPerKg * c.massKg * c.q10 ** ((tCoreC - c.tRefC) / 10), 0)
}

/** piecewise linear [[x, y], ...], clamped at both ends */
export function interpolate(points: number[][], x: number): number {
  let prev = points[0]!
  for (const point of points) {
    if (x <= point[0]!) {
      const span = point[0]! - prev[0]!
      return span ? prev[1]! + ((point[1]! - prev[1]!) * (x - prev[0]!)) / span : point[1]!
    }
    prev = point
  }
  return prev[1]!
}

/** great-circle distance */
export function distanceKm(aLat: number, aLon: number, bLat: number, bLon: number): number {
  const rad = Math.PI / 180
  const h =
    Math.sin(((bLat - aLat) * rad) / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(((bLon - aLon) * rad) / 2) ** 2
  return 2 * 6371 * Math.asin(Math.sqrt(h))
}
