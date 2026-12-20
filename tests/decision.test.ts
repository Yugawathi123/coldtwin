/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { params as p, productById } from '../src/data'
import { evaluateAlerts } from '../src/decision/alerts'
import { buildChain, decodeQr, encodeQr, firstBroken } from '../src/decision/passport'
import { rootCause, type Evidence } from '../src/decision/rootCause'
import { runScenario } from './helpers'

const healthy: Evidence = {
  door: 0, airRiseCPerMin: 0, tAirC: 4, tAmbC: 32, setpointC: 4, compressorOn: 0, currentOffMin: 0, healthScore: 1,
  coolingEfficiency: 1, insulationIndex: 1, duty: 0.3, tripMin: 100, coreMinusAirC: 0, sensorFault: null,
}

describe('root cause', () => {
  const top = (e: Partial<Evidence>) => rootCause({ ...healthy, ...e }, p)[0]!
  it('names the cause the evidence points to', () => {
    expect(top({}).id).toBe('none')
    expect(top({ door: 1, airRiseCPerMin: 3 }).id).toBe('door')
    expect(top({ healthScore: 0.2 }).id).toBe('compressor')
    expect(top({ currentOffMin: 5, tAirC: 9 }).id).toBe('power')
    expect(top({ insulationIndex: 1.6 }).id).toBe('insulation')
    expect(top({ tAmbC: 45, duty: 0.95 }).id).toBe('ambient')
    expect(top({ sensorFault: { probe: 'airProbe', type: 'drift', confidence: 0.9 } }).id).toBe('sensor')
    expect(top({ door: 1 }).confidence).toBeGreaterThan(0.5)
  })
})

describe('alerts', () => {
  const at = (probability: number) =>
    evaluateAlerts([], { ts: 1, causes: rootCause(healthy, p), sensorFault: null, excursion: { probability, etaMin: 20 } }, p)
  it('needs at least the threshold probability', () => {
    expect(at(0.6)).toHaveLength(0)
    expect(at(0.8)[0]).toMatchObject({ id: 'excursion', etaMin: 20 })
  })
})

describe('passport', () => {
  it('verifies an intact chain and finds a tampered record', async () => {
    const chain = await buildChain([[0, 4, 0.1, 10, '', 'esp32'], [15, 4.2, 0.1, 9.9, '', 'esp32'], [30, 4.1, 0.1, 9.8, '', 'esp32']])
    expect(await firstBroken(chain)).toBe(-1)
    chain[1]!.record = [15, 3, 0.1, 9.9, '', 'esp32']
    expect(await firstBroken(chain)).toBe(1)
    // relabelling where the data came from is also a change
    chain[1]!.record = [15, 4.2, 0.1, 9.9, '', 'synthetic']
    expect(await firstBroken(chain)).toBe(1)
  })
  it('QR payload keeps its source and stays small on long trips', () => {
    const p = { tripId: `${'T'.repeat(32)}_20261218T0030Z`, latestHash: 'a'.repeat(64), recordCount: 100000, source: 'esp32' as const }
    expect(decodeQr(encodeQr(p))).toEqual(p)
    expect(encodeQr(p).length).toBeLessThan(400)
    expect(decodeQr('junk')).toBeNull()
    expect(decodeQr(btoa(JSON.stringify({ ...p, source: 'constructor' })))).toBeNull()
  })
})

describe('layering', () => {
  it('twin and decision never import the simulator', () => {
    for (const dir of ['src/twin', 'src/decision'])
      for (const f of readdirSync(dir)) expect(readFileSync(`${dir}/${f}`, 'utf8')).not.toMatch(/from '.*\/sim(\/|')/)
  })
})

describe('end to end', () => {
  it('normal trip raises nothing', () => {
    const r = runScenario('normal', 360)
    expect([...r.alerts.keys()]).toEqual([])
    expect(r.snap.records.length).toBeGreaterThanOrEqual(24)
  })
  it('detects the failing compressor', () => expect(runScenario('compressor', 300).alerts.has('compressor')).toBe(true))
  it('warns of the power-cut excursion at least 30 min before the core leaves its range', () => {
    const r = runScenario('power', 260)
    const leftAtMin = r.truth.findIndex((t) => t.tCoreC > productById('vaccine').maxC) * (p.tickSeconds / 60)
    expect(r.alerts.has('power')).toBe(true)
    expect(leftAtMin - r.alerts.get('excursion')!).toBeGreaterThanOrEqual(30)
  })
  it('detects the drifting air probe', () => {
    const r = runScenario('sensor', 200)
    expect(r.alerts.has('sensor:airProbe')).toBe(true)
    expect(r.snap.air.type).toBe('drift')
  })
  it('flags insulation and freeze risk, and ranks five options', () => {
    expect(runScenario('insulation', 200).snap.calibration.insulationIndex).toBeGreaterThan(1.3)
    const freeze = runScenario('freeze', 30)
    expect(freeze.alerts.has('excursion')).toBe(true)
    expect(freeze.snap.options).toHaveLength(5)
  })
})
