import type { Params } from '../data'
import type { Estimate } from '../twin/estimator'
import { forecast, type ForecastPoint, type Plan } from '../twin/forecast'
import type { Cargo, TwinModel } from '../twin/model'
import { distanceKm } from '../physics'
import { rate, rslDays, type ShelfState } from '../twin/shelfLife'
import type { ColdStore } from '../types'

export interface Detour {
  name: string
  extraMin: number
  demo: boolean
}

/** nearest store the truck can reach within the what-if horizon, or null when there is none to offer */
export function nearestStore(stores: ColdStore[], lat: number | null, lon: number | null, p: Params): Detour | null {
  const w = p.whatIf
  return (
    stores
      .map((s) => {
        const km = lat === null || lon === null ? null : distanceKm(lat, lon, s.lat, s.lon)
        const extraMin = s.extraMin ?? (km === null ? Infinity : Math.max(1, Math.round((60 * km * w.detourRoadFactor) / w.detourSpeedKmh)))
        return { name: s.name, demo: !!s.demo, extraMin, km: km ?? 0 }
      })
      .filter((s) => s.extraMin < w.horizonMin)
      .sort((a, b) => a.km - b.km)[0] ?? null
  )
}

export interface WhatIfInput {
  ts: number
  estimate: Estimate
  model: TwinModel
  compressorOn: 0 | 1
  door: 0 | 1
  unitAvailable: boolean
  setpointC: number
  tripMin: number
  ambientAt: (tMin: number) => number
  stops: { atMin: number; durationMin: number }[]
  shelf: ShelfState[]
  coldStore: Detour | null
}

export interface Option {
  id: 'continue' | 'precool' | 'reorder' | 'divert' | 'doors'
  label: string
  note: string
  extraMin: number
  /** set when the option can be sent to the unit */
  setpointC: number | null
  points: ForecastPoint[]
  rslDays: number[]
  savedDays: number
  score: number
}

/** RSL per consignment at the end of a predicted core path; a handed-over one is held at its setpoint */
function rslAtEnd(points: ForecastPoint[], cargo: Cargo, shelf: ShelfState[], handOver?: { index: number; atMin: number }) {
  return cargo.map((product, i) => {
    const s = shelf[i]!
    let used = s.used[0]
    let freezeMin = s.freezeMin
    let k = s.kAvg
    for (const pt of points.slice(1)) {
      const t = handOver?.index === i && pt.tMin >= handOver.atMin ? product.setpointC : pt.tCore
      k = rate(product, t)
      used += (k * 60) / (product.shelfLifeRefDays * 86400)
      if (product.freezeLimitC !== undefined && t < product.freezeLimitC) freezeMin++
    }
    if (product.freezeToleranceMin !== undefined && freezeMin > product.freezeToleranceMin) return 0
    return rslDays(used, k, product)
  })
}

export function rankOptions(x: WhatIfInput, p: Params): Option[] {
  const w = p.whatIf
  const cargo = x.model.cargo
  const plannedStop = (tMin: number) => {
    const at = x.tripMin + tMin
    return x.stops.some((s) => at >= s.atMin && at < s.atMin + w.plannedDoorOpenMin)
  }
  const base = (tMin: number): Plan => ({
    tAmbC: x.ambientAt(tMin),
    door: (x.door && tMin < w.assumedDoorOpenMin) || plannedStop(tMin) ? 1 : 0,
    unitAvailable: x.unitAvailable,
    setpointC: x.setpointC,
  })
  const run = (plan: (tMin: number) => Plan, start = x.estimate, model = x.model, ts = x.ts, horizonMin = w.horizonMin) =>
    forecast(start, model, ts, x.compressorOn, plan, horizonMin, w.stepS)

  const floor = Math.max(...cargo.map((c) => c.minC + p.refrigeration.thermostatBandC))
  const precool = Math.min(x.setpointC, Math.max(floor, x.setpointC - w.precoolDeltaC))

  // shortcut: the consignment with the least life left is "the risky one"; use real drop plans once there is a manifest
  const lives = cargo.map((c, i) => rslDays(x.shelf[i]!.used[0], x.shelf[i]!.kAvg, c) / c.shelfLifeRefDays)
  const riskiest = lives.indexOf(Math.min(...lives))
  const nextStop = x.stops.find((s) => s.atMin > x.tripMin)
  const handOver = cargo.length > 1 && nextStop ? { index: riskiest, atMin: nextStop.atMin - x.tripMin } : undefined

  const divertTo = (store: Detour) => {
    const arrive = store.extraMin
    // on the way the truck keeps its current unit; inside the cold store its faults no longer matter
    const toStore = run((t) => ({ ...base(t), door: 0 }), x.estimate, x.model, x.ts, arrive)
    const inStore = run(
      () => ({ tAmbC: x.setpointC, door: 0, unitAvailable: true, setpointC: x.setpointC }),
      { ...x.estimate, tAir: x.setpointC, tCore: toStore.at(-1)!.tCore },
      { ...x.model, qCoolW: p.refrigeration.qCoolNomW },
      x.ts + arrive * 60,
      w.horizonMin - arrive,
    )
    return [...toStore.slice(0, -1), ...inStore.map((pt) => ({ ...pt, tMin: pt.tMin + arrive }))]
  }

  const continuePoints = run(base)
  const specs: Omit<Option, 'rslDays' | 'savedDays' | 'score'>[] = [
    { id: 'continue', label: 'Continue as planned', note: 'No change', extraMin: 0, setpointC: null, points: continuePoints },
    {
      id: 'precool',
      label: `Pre-cool to ${precool.toFixed(1)} °C`,
      note: precool < x.setpointC ? 'Store cold before the next heat load' : 'Already at the product minimum',
      extraMin: 0,
      setpointC: precool < x.setpointC ? precool : null,
      points: run((t) => ({ ...base(t), setpointC: precool })),
    },
    {
      id: 'reorder',
      label: 'Re-order drops',
      note: handOver ? `Deliver ${cargo[riskiest]!.name} first` : 'Needs two or more consignments and a later stop',
      extraMin: 0,
      setpointC: null,
      points: continuePoints,
    },
    ...(x.coldStore
      ? [
          {
            id: 'divert' as const,
            label: `Divert to ${x.coldStore.name}`,
            note: `${x.coldStore.extraMin} min extra travel`,
            extraMin: x.coldStore.extraMin,
            setpointC: null,
            points: divertTo(x.coldStore),
          },
        ]
      : []),
    {
      id: 'doors',
      label: 'Keep doors shut',
      note: 'Skip door openings at stops',
      extraMin: 0,
      setpointC: null,
      points: run((t) => ({ ...base(t), door: 0 })),
    },
  ]
  const baseline = rslAtEnd(continuePoints, cargo, x.shelf)
  return specs
    .map((o) => {
      const rsl = rslAtEnd(o.points, cargo, x.shelf, o.id === 'reorder' ? handOver : undefined)
      const savedDays = rsl.reduce((s, v, i) => s + v - baseline[i]!, 0)
      return { ...o, rslDays: rsl, savedDays, score: savedDays - o.extraMin * w.costDaysPerMin }
    })
    .sort((a, b) => b.score - a.score)
}
