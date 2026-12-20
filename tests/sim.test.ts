import { describe, expect, it } from 'vitest'
import { params, scenarioById } from '../src/data'
import { createSim } from '../src/sim/model'

const run = (sim: ReturnType<typeof createSim>, minutes: number) => {
  const ticks = []
  for (let i = 0; i < (minutes * 60) / params.tickSeconds; i++) ticks.push(sim.step())
  return ticks
}

describe('simulator', () => {
  it('steady state holds the setpoint', () => {
    const last = run(createSim(scenarioById('normal'), 't'), 120).slice(-360)
    const mean = last.reduce((s, t) => s + t.truth.tAirC, 0) / last.length
    expect(Math.abs(mean - 13.5)).toBeLessThan(0.6)
  })

  it('an open door warms air much faster than cargo', () => {
    const sim = createSim(scenarioById('normal'), 't')
    const before = run(sim, 60).at(-1)!.truth
    sim.inject({ type: 'door', atMin: 0, durationMin: 5 })
    const after = run(sim, 5).at(-1)!.truth
    expect(after.tAirC - before.tAirC).toBeGreaterThan(5)
    expect(after.tCoreC - before.tCoreC).toBeLessThan(1)
  })

  it('emits faults: power cut, dropout, stuck, bursts', () => {
    const sim = createSim(scenarioById('normal'), 't')
    expect(run(sim, 30).some((t) => t.msg.currentBurst?.length === 1024)).toBe(true)
    sim.inject({ type: 'power', atMin: 0, durationMin: 5 })
    sim.inject({ type: 'sensor', atMin: 0, probe: 'coreProbe', mode: 'dropout' })
    sim.inject({ type: 'sensor', atMin: 0, probe: 'airProbe', mode: 'stuck' })
    const ticks = run(sim, 4)
    expect(ticks.every((t) => t.msg.currentRmsA < 0.2 && t.msg.tCoreC === null)).toBe(true)
    expect(new Set(ticks.map((t) => t.msg.tAirC)).size).toBe(1)
  })
})
