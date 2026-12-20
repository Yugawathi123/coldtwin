// Submission evidence: ColdTwin against an ordinary air-temperature alarm, on the simulator. Run: npm run evidence
import { mkdirSync, writeFileSync } from 'node:fs'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import { params as p, productById, routes, scenarios } from '../src/data'
import { TwinPipeline } from '../src/decision/pipeline'
import { createSim, drawMismatch } from '../src/sim/model'

const SEED = 90000 // not used for tuning (20000+) or for the stress test (5000+)
const SEEDS = 20
const MARGIN_C = 1 // the air alarm allows 1 °C beyond the product range, or normal compressor cycling would set it off
const HOLD_MIN = [0, 15, 30] // how long the air must stay out before the alarm sounds
/** expected cause and the minute its fault starts */
const FAULT: Record<string, [string, number]> = { door: ['door', 150], compressor: ['compressor', 60], heatwave: ['ambient', 80], sensor: ['sensor', 90], power: ['power', 120], insulation: ['insulation', 0] }

interface Run {
  trip: string; probe: boolean; seed: number
  coreLeftMin: number | null; twinMin: number | null; airMin: (number | null)[]
  causeDelayMin: number | null; falseSensorMin: number
}

function run(index: number, probe: boolean, seed: number, trace?: string[]): Run {
  const s = { ...scenarios[index]!, coreProbe: probe }
  const mismatch = drawMismatch(seed)
  const sim = createSim(s, 'evidence', seed, undefined, mismatch)
  const cargo = s.cargo.map((c) => ({ ...productById(c.product), massKg: c.massKg }))
  const minC = Math.max(...cargo.map((c) => c.minC))
  const maxC = Math.min(...cargo.map((c) => c.maxC))
  const twin = new TwinPipeline({ cargo, stops: routes[s.route]!.stops, ambient: s.ambient, coldStores: [] }, { start: mismatch.start })
  const r: Run = { trip: s.name, probe, seed, coreLeftMin: null, twinMin: null, airMin: HOLD_MIN.map(() => null), causeDelayMin: null, falseSensorMin: 0 }
  const fault = FAULT[s.id]
  let outSince: number | null = null
  for (let i = 0; !sim.done; i++) {
    const { msg, truth } = sim.step()
    twin.update(msg)
    const t = (i * p.tickSeconds) / 60
    if (r.coreLeftMin === null && (truth.tCoreC < minC || truth.tCoreC > maxC)) r.coreLeftMin = t
    if (msg.tAirC !== null) outSince = msg.tAirC < minC - MARGIN_C || msg.tAirC > maxC + MARGIN_C ? (outSince ?? t) : null
    HOLD_MIN.forEach((hold, k) => { if (outSince !== null && r.airMin[k] === null && t - outSince >= hold) r.airMin[k] = t })
    if (i % (60 / p.tickSeconds)) continue
    const q = twin.snapshot()!
    if (r.twinMin === null && q.alerts.some((a) => a.id === 'excursion')) r.twinMin = t
    const cause = q.causes[0]!.id
    if (fault && r.causeDelayMin === null && t >= fault[1] && cause === fault[0]) r.causeDelayMin = t - fault[1]
    if (cause === 'sensor' && s.id !== 'sensor') r.falseSensorMin++
    trace?.push([t, msg.tAirC, truth.tCoreC.toFixed(3), q.estimate.tCore.toFixed(3), q.coreSigmaC.toFixed(3), q.excursion.probability.toFixed(3)].join(','))
  }
  return r
}

if (!isMainThread) {
  const { index, probe } = workerData as { index: number; probe: boolean }
  parentPort!.postMessage(Array.from({ length: SEEDS }, (_, k) => run(index, probe, SEED + k)))
}

/** one worker per trip, so a run uses several cores */
const inWorker = (index: number, probe: boolean) =>
  new Promise<Run[]>((resolve, reject) => {
    new Worker(new URL(import.meta.url), { workerData: { index, probe } }).once('message', resolve).once('error', reject)
  })

async function main() {
  const median = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor((xs.length - 1) / 2)]! : null)
  const out = 'evidence'
  mkdirSync(out, { recursive: true })
  const trace: string[] = ['tripMin,airMeasuredC,coreTrueC,coreEstimateC,coreSigmaC,excursionProbability']
  const power = scenarios.findIndex((s) => s.id === 'power')
  const example = run(power, false, SEED, trace)
  writeFileSync(`${out}/power-cut-trace.csv`, trace.join('\n') + '\n')

  const runs: Run[] = []
  for (const probe of [true, false]) runs.push(...(await Promise.all(scenarios.map((_, i) => inWorker(i, probe)))).flat())
  writeFileSync(
    `${out}/runs.csv`,
    ['trip,coreProbe,seed,coreLeftRangeMin,coldTwinAlertMin,airAlarm0Min,airAlarm15Min,airAlarm30Min,causeDelayMin,falseSensorMin',
      ...runs.map((r) => [r.trip, r.probe, r.seed, r.coreLeftMin, r.twinMin, ...r.airMin, r.causeDelayMin, r.falseSensorMin].map((v) => v ?? '').join(','))].join('\n') + '\n',
  )

  const judge = (of: (r: Run) => number | null) => {
    const safe = runs.filter((r) => r.coreLeftMin === null)
    // cargo already out of range when loaded leaves nothing to predict
    const left = runs.filter((r) => r.coreLeftMin !== null && r.coreLeftMin > 1)
    return {
      falseAlarms: safe.filter((r) => of(r) !== null).length, safeTrips: safe.length,
      missed: left.filter((r) => of(r) === null).length, excursions: left.length,
      medianLeadMin: median(left.filter((r) => of(r) !== null).map((r) => r.coreLeftMin! - of(r)!)),
    }
  }
  const names = [...new Set(runs.map((r) => r.trip))]
  const summary = {
    example,
    loadedOutOfRange: runs.filter((r) => r.coreLeftMin !== null && r.coreLeftMin <= 1).length,
    coldTwin: judge((r) => r.twinMin),
    airAlarm: Object.fromEntries(HOLD_MIN.map((h, k) => [`${h} min`, judge((r) => r.airMin[k]!)])),
    trips: names.map((trip) => {
      const rs = runs.filter((r) => r.trip === trip)
      const found = rs.filter((r) => r.causeDelayMin !== null).map((r) => r.causeDelayMin!)
      return {
        trip, runs: rs.length, coreLeft: rs.filter((r) => r.coreLeftMin !== null).length,
        twinAlerts: rs.filter((r) => r.twinMin !== null).length, airAlarms: HOLD_MIN.map((_, k) => rs.filter((r) => r.airMin[k] !== null).length),
        causeFound: found.length, causeMinMedianMax: [Math.min(...found), median(found), Math.max(...found)],
        leadMin: rs.filter((r) => (r.coreLeftMin ?? 0) > 1 && r.twinMin !== null).map((r) => Math.round(r.coreLeftMin! - r.twinMin!)).sort((a, b) => a - b),
      }
    }),
    // a fault-free-sensor run where "sensor fault" was the top cause for over an hour
    falseSensor: [true, false].map((probe) => {
      const rs = runs.filter((r) => r.probe === probe && r.trip !== 'Air probe drifting')
      return { probe, runs: rs.length, affected: rs.filter((r) => r.falseSensorMin > 60).length, sensorSets: new Set(rs.filter((r) => r.falseSensorMin > 60).map((r) => r.seed)).size }
    }),
  }
  writeFileSync(`${out}/summary.json`, JSON.stringify(summary, null, 1) + '\n')
  console.log(JSON.stringify(summary, null, 1))
}
if (isMainThread) await main()
