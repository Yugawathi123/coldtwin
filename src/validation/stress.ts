// Runs the twin against the simulator's hidden truth, with and without deliberate model mismatch.
// The only non-test code that sees both sides; the twin still receives nothing but SensorMessages.
import { params as p, productById, routes, scenarioById, scenarios } from '../data'
import { TwinPipeline } from '../decision/pipeline'
import { createSim, drawMismatch } from '../sim/model'
import { addSample, emptyValidation, metrics, type Validation } from '../store/validation'

export interface TripResult {
  core: Validation
  /** the same trip with the twin's starting insulation and cooling values never corrected */
  uncalibrated: Validation
  /** insulation and cooling errors against the truth, as fractions, at the start and the end */
  uaError: [number, number]
  qCoolError: [number, number]
}

/** mismatchSeed null = the twin starts with the simulator's own values and clean sensors */
export function runTrip(scenarioId: string, coreProbe: boolean, mismatchSeed: number | null): TripResult {
  const scenario = { ...scenarioById(scenarioId), coreProbe }
  const mismatch = mismatchSeed === null ? undefined : drawMismatch(mismatchSeed)
  const sim = createSim(scenario, 'validation', mismatchSeed ?? undefined, undefined, mismatch)
  const manifest = {
    cargo: scenario.cargo.map((c) => ({ ...productById(c.product), massKg: c.massKg })),
    stops: routes[scenario.route]!.stops,
    ambient: scenario.ambient,
    coldStores: [],
  }
  const twin = (selfCalibrate: boolean) => new TwinPipeline(manifest, { start: mismatch?.start, selfCalibrate, estimateOnly: true })
  const runs = [
    { twin: twin(true), v: emptyValidation() },
    { twin: twin(false), v: emptyValidation() },
  ] as const
  const errors: { ua: number; q: number }[] = []
  while (!sim.done) {
    const { msg, truth } = sim.step()
    for (const r of runs) {
      // the current burst only feeds compressor health, not the estimate
      r.twin.update({ ...msg, currentBurst: null })
      const snap = r.twin.snapshot()!
      addSample(r.v, snap.tripMin, truth.tCoreC, snap.estimate.tCore, snap.coreSigmaC, false)
    }
    const cal = runs[0].twin.snapshot()!.calibration
    const qTrue = p.refrigeration.qCoolNomW * (1 - p.sim.qCoolWearLoss * truth.wear)
    errors[errors.length ? 1 : 0] = { ua: Math.abs(cal.uaWallWPerK / truth.uaWall - 1), q: Math.abs(cal.qCoolW / qTrue - 1) }
  }
  const [first, last] = errors as [(typeof errors)[0], (typeof errors)[0]]
  return { core: runs[0].v, uncalibrated: runs[1].v, uaError: [first.ua, last.ua], qCoolError: [first.q, last.q] }
}

export interface Row {
  trip: string
  coreProbe: boolean
  maeC: number
  maxC: number
  insidePct: number
  /** mean error of the same runs with self-calibration switched off */
  maeUncalibratedC: number
  uaError: [number, number]
  qCoolError: [number, number]
}

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
const pool = (vs: Validation[]): Validation => ({
  n: vs.reduce((a, v) => a + v.n, 0),
  sumAbsC: vs.reduce((a, v) => a + v.sumAbsC, 0),
  maxAbsC: Math.max(...vs.map((v) => v.maxAbsC)),
  inside: vs.reduce((a, v) => a + v.inside, 0),
  series: [],
})

/** one table row: a trip with or without a core probe; stress runs are repeated with different random mismatches */
export function tripRow(scenarioIndex: number, coreProbe: boolean, stress: boolean): Row {
  const scenario = scenarios[scenarioIndex]!
  const seeds = stress
    ? Array.from({ length: p.stress.runsPerTrip }, (_, i) => p.stress.reportSeed + (scenarioIndex * 2 + (coreProbe ? 1 : 0)) * 100 + i)
    : [null]
  const runs = seeds.map((seed) => runTrip(scenario.id, coreProbe, seed))
  const m = metrics(pool(runs.map((r) => r.core)))
  const errors = (key: 'uaError' | 'qCoolError'): [number, number] => [mean(runs.map((r) => r[key][0])), mean(runs.map((r) => r[key][1]))]
  return {
    trip: scenario.name,
    coreProbe,
    ...m,
    maeUncalibratedC: metrics(pool(runs.map((r) => r.uncalibrated))).maeC,
    uaError: errors('uaError'),
    qCoolError: errors('qCoolError'),
  }
}

export type StressMessage = { stress: boolean; row: Row }

/** every table row, consistency check first */
export function* allRows(): Generator<StressMessage> {
  for (const stress of [false, true])
    for (const coreProbe of [true, false]) for (let i = 0; i < scenarios.length; i++) yield { stress, row: tripRow(i, coreProbe, stress) }
}
export const ROW_COUNT = 4 * scenarios.length

/** all trips weigh the same: they are equally long */
export const overall = (rows: Row[]) => ({
  maeC: mean(rows.map((r) => r.maeC)),
  maxC: Math.max(...rows.map((r) => r.maxC)),
  insidePct: mean(rows.map((r) => r.insidePct)),
  maeUncalibratedC: mean(rows.map((r) => r.maeUncalibratedC)),
})
