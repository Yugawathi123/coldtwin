import { describe, expect, it } from 'vitest'
import { params as p, productById, scenarioById } from '../src/data'
import { createSim } from '../src/sim/model'
import { calibrate, indices, initCalibration } from '../src/twin/calibration'
import { analyzeBurst, dutyCycle } from '../src/twin/compressorHealth'
import { initEstimate, predict, sigmaCore, update } from '../src/twin/estimator'
import { excursion, forecast } from '../src/twin/forecast'
import { validateMessage } from '../src/twin/ingest'
import type { TwinModel } from '../src/twin/model'
import { initProbeHealth, switchResidualZ, updateProbe, type ProbeSample } from '../src/twin/sensorHealth'
import { initShelf, rate, shelfReport, updateShelf } from '../src/twin/shelfLife'

const model: TwinModel = {
  uaWall: p.uaWall0WPerK,
  qCoolW: p.refrigeration.qCoolNomW,
  cargo: [{ ...productById('milk'), massKg: 3000 }],
  p,
}
const u = { ts: p.sim.startEpochS, tAmbC: 32, door: 0 as const, compressorOn: 0 as const }

describe('estimator', () => {
  it('pulls toward measurements and shrinks uncertainty', () => {
    let e = initEstimate(10, 10, 2)
    for (let i = 0; i < 100; i++) e = update(update(predict(e, u, model, 5), 'air', 4, 0.04), 'core', 5, 0.04)
    expect(Math.abs(e.tAir - 4)).toBeLessThan(0.5)
    expect(Math.abs(e.tCore - 5)).toBeLessThan(0.3)
    expect(sigmaCore(e, p)).toBeLessThan(0.2)
  })
})

describe('calibration', () => {
  const identify = (insulation: number, wear: number) => {
    const sim = createSim(scenarioById('normal'), 't')
    if (insulation) sim.inject({ type: 'insulation', atMin: 0, value: insulation })
    if (wear) sim.inject({ type: 'wear', atMin: 0, value: wear })
    let cal = initCalibration(p)
    for (let i = 0; i < 1400; i++) {
      const { msg, truth } = sim.step()
      const inputs = { ts: msg.ts, tAmbC: msg.tAmbC!, door: msg.door, compressorOn: msg.compressorOn }
      cal = calibrate(cal, inputs, msg.tAirC, truth.tCoreC, 5, p)
    }
    return indices(cal, p)
  }
  it('stays near 1 on a healthy truck', () => {
    const i = identify(0, 0)
    expect(indices(initCalibration(p), p)).toMatchObject({ insulationFitted: false, coolingFitted: false })
    expect(i).toMatchObject({ insulationFitted: true, coolingFitted: true })
    expect(i.insulationIndex).toBeLessThan(1.3)
    expect(i.coolingEfficiency).toBeGreaterThan(0.8)
  })
  it('finds degraded insulation', () => expect(identify(0.6, 0).insulationIndex).toBeGreaterThan(1.3))
  it('finds lost cooling capacity', () => expect(identify(0, 0.8).coolingEfficiency).toBeLessThan(0.75))
})

describe('forecast', () => {
  it('predicts a rising core with no power and a widening band', () => {
    const pts = forecast(initEstimate(4, 4, 0.1), model, u.ts, 0, () => ({ tAmbC: 40, door: 1, unitAvailable: false, setpointC: 4 }))
    expect(pts).toHaveLength(p.forecast.horizonMin + 1)
    expect(pts.at(-1)!.tCore).toBeGreaterThan(pts[0]!.tCore)
    expect(pts.at(-1)!.sigmaCore).toBeGreaterThan(pts[0]!.sigmaCore)
    expect(excursion(pts, 1, 4.5).etaMin).toBeGreaterThan(0)
    expect(excursion(pts, 1, 4.5).probability).toBeGreaterThan(0.7)
    expect(excursion(pts.slice(0, 1), 1, 7).probability).toBeLessThan(0.01)
  })
})

describe('sensor health', () => {
  const feed = (samples: Partial<ProbeSample>[]) =>
    samples.reduce(
      (h, s, i) => updateProbe(h, { ts: i * 120, value: 4 + (i % 2) * 0.1, z: 0, driftZ: null, predictedStepC: 0.1, ...s }, p),
      initProbeHealth(),
    )
  const n = (k: number, s: Partial<ProbeSample>) => Array.from({ length: k }, () => s)
  it('flags dropout, stuck, spike and drift, not healthy data', () => {
    expect(feed(n(30, {})).status).toBe('ok')
    expect(feed(n(4, { value: null }))).toMatchObject({ status: 'faulty', type: 'dropout' })
    expect(feed(n(20, { value: 4 }))).toMatchObject({ status: 'faulty', type: 'stuck' })
    expect(feed([{ z: 9 }])).toMatchObject({ status: 'suspect', type: 'spike' })
    expect(feed(n(20, { driftZ: -2 }))).toMatchObject({ status: 'faulty', type: 'drift' })
  })
  it('only produces drift evidence when the compressor switches', () => {
    expect(switchResidualZ(0, 0, 9, 4, p)).toBeNull()
    expect(switchResidualZ(0, 1, 4.5, 4, p)).toBeCloseTo(0)
  })
})

describe('compressor health', () => {
  const score = (wear: number) => {
    const sim = createSim(scenarioById('normal'), 't')
    sim.inject({ type: 'wear', atMin: 0, value: wear })
    for (let i = 0; i < 2000; i++) {
      const burst = sim.step().msg.currentBurst
      const s = burst && analyzeBurst(burst, p)
      if (s) return s.healthScore
    }
    throw new Error('no burst')
  }
  it('scores a healthy unit high and a worn one low', () => {
    expect(score(0)).toBeGreaterThan(0.9)
    expect(score(0.8)).toBeLessThan(0.6)
    expect(dutyCycle([1, 1, 0, 1])).toBe(0.75)
  })
})

describe('shelf life', () => {
  const milk = productById('milk')
  it('consumes life faster when warm and reports a range', () => {
    expect(rate(milk, 14)).toBeCloseTo(3)
    let s = initShelf()
    for (let i = 0; i < 100; i++) s = updateShelf(s, milk, 10, 0.5, 60, 3600)
    const r = shelfReport(s, milk, 10, 0.5)
    expect(r.rslDays).toBeLessThan(10)
    expect(r.rslLoDays).toBeLessThan(r.rslDays)
    expect(r.rslHiDays).toBeGreaterThan(r.rslDays)
  })
  it('flags vaccine potency on any freeze and penalises chilling', () => {
    const vaccine = productById('vaccine')
    const s = updateShelf(initShelf(), vaccine, -1, 0, 60, 3600)
    expect(shelfReport(s, vaccine, -1, 0).potencyAtRisk).toBe(true)
    expect(rate(productById('banana'), 11)).toBeGreaterThan(1.9)
  })
})

describe('ingest', () => {
  it('accepts simulator messages and rejects malformed ones', () => {
    const { msg } = createSim(scenarioById('normal'), 't').step()
    expect(validateMessage(JSON.parse(JSON.stringify(msg)))).not.toBeNull()
    expect(validateMessage({ ...msg, door: 2 })).toBeNull()
    expect(validateMessage({ ...msg, tAirC: '4' })).toBeNull()
    expect(validateMessage(null)).toBeNull()
  })
})
