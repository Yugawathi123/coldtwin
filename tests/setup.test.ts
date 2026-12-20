import { describe, expect, it } from 'vitest'
import { parameterInfo, parameterValue, params, products } from '../src/data'
import { TwinPipeline } from '../src/decision/pipeline'
import { nearestStore } from '../src/decision/whatIf'
import { createSim } from '../src/sim/model'
import { newTruck, scenarioDefaults, setpointWarnings, tripScenario, validateColdStore, validateProduct, validateTruck, type TruckConfig } from '../src/store/setup'
import type { Product } from '../src/types'

const grapes: Product = {
  id: 'custom-grapes', name: 'Grapes', setpointC: 0, tRefC: 0, minC: -1, maxC: 2, q10: 3, shelfLifeRefDays: 40, respirationWPerKg: 0.01,
}
const truck: TruckConfig = { ...newTruck(), truckId: 'TN-09-RF-0100', cargo: [{ product: 'custom-grapes', massKg: 2500 }], setpointC: 0 }

describe('truck setup', () => {
  it('accepts a complete truck and explains what is wrong with a bad one', () => {
    expect(validateTruck(truck, [], [...products, grapes])).toEqual([])
    const bad = validateTruck({ ...truck, truckId: 'a/b', setpointC: NaN, cargo: [{ product: 'x', massKg: 0 }] }, [], products)
    expect(bad).toHaveLength(4)
    expect(validateTruck(truck, ['TN-09-RF-0100'], [...products, grapes])[0]).toMatch(/already in use/)
    expect(validateTruck({ ...truck, source: 'mqtt', brokerUrl: 'http://x' }, [], [...products, grapes])[0]).toMatch(/ws:\/\//)
  })
  it('warns when one setpoint cannot suit a mixed load', () => {
    const mixed = { ...truck, ...scenarioDefaults('freeze') }
    expect(setpointWarnings(mixed, products)).toHaveLength(2)
  })
})

describe('product setup', () => {
  it('accepts sensible values and rejects inconsistent ones', () => {
    expect(validateProduct(grapes, products)).toEqual([])
    expect(validateProduct({ ...grapes, name: 'Banana (green)' }, products)[0]).toMatch(/already/)
    expect(validateProduct({ ...grapes, minC: 3 }, products)[0]).toMatch(/below the highest/)
    expect(validateProduct({ ...grapes, q10: NaN }, products)[0]).toMatch(/Q10/)
  })
})

describe('sources', () => {
  it('says which part of every preset value is an unverified estimate', () => {
    for (const x of [...products, ...parameterInfo]) expect(x.source).toMatch(/engineering estimate/i)
    for (const x of parameterInfo) expect(x.confidence).toBe('low')
    for (const x of parameterInfo) expect(parameterValue(x.path), x.path).toBeTypeOf('number')
  })
})

describe('cold stores', () => {
  const store = { name: 'Vellore', lat: 12.9165, lon: 79.1325 }
  it('checks what was entered', () => {
    expect(validateColdStore(store, [])).toEqual([])
    expect(validateColdStore(store, ['vellore'])[0]).toMatch(/already/)
    expect(validateColdStore({ name: '', lat: 91, lon: NaN }, [])).toHaveLength(3)
  })
  it('works out the detour from the truck position and offers nothing it cannot reach', () => {
    const near = nearestStore([store], 12.9165, 79.0, params)!
    expect(near.name).toBe('Vellore')
    expect(near.demo).toBe(false)
    // about 14 km, times the road factor, at the detour speed
    expect(near.extraMin).toBeGreaterThan(20)
    expect(near.extraMin).toBeLessThan(40)
    expect(nearestStore([store], null, null, params)).toBeNull()
    expect(nearestStore([store], 28.6, 77.2, params)).toBeNull()
    expect(nearestStore([], 12.9, 79, params)).toBeNull()
  })
})

describe('adaptive twin', () => {
  it('simulates a trip with a product entered in the dashboard', () => {
    const sim = createSim(tripScenario(truck), truck.truckId, undefined, [...products, grapes])
    const twin = new TwinPipeline({ cargo: [{ ...grapes, massKg: 2500 }], stops: [], ambient: [[0, 0]], coldStores: [] })
    for (let i = 0; i < 720; i++) twin.update(sim.step().msg)
    const snap = twin.snapshot()!
    expect(snap.msg.setpointC).toBe(0)
    expect(Math.abs(snap.estimate.tCore)).toBeLessThan(1)
    expect(snap.shelf[0]!.product.name).toBe('Grapes')
    expect(snap.options).toHaveLength(4) // no cold store data, so no diversion
  })
  it('runs a live-style truck without a core probe, route or weather plan', () => {
    const sim = createSim({ ...tripScenario(truck), coreProbe: false }, 'live', undefined, [...products, grapes])
    const twin = new TwinPipeline({ cargo: [{ ...grapes, massKg: 2500 }], stops: [], ambient: [[0, 0]], coldStores: [] })
    for (let i = 0; i < (60 * 60) / params.tickSeconds; i++) twin.update({ ...sim.step().msg, source: 'esp32' })
    const snap = twin.snapshot()!
    expect(snap.core).toBeNull()
    expect(Number.isFinite(snap.forecast.at(-1)!.tCore)).toBe(true)
  })
})
