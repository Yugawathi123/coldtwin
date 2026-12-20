import { describe, expect, it } from 'vitest'
import { injections, params } from '../src/data'
import { runScenario } from './helpers'

/** healthy hour, press the demo button, keep going; returns everything the twin said afterwards */
function press(label: string, minutes: number) {
  const r = runScenario('normal', 60)
  r.sim.inject(injections.find((i) => i.label === label)!.fault)
  const seen = new Set<string>()
  for (let i = 0; i < (minutes * 60) / params.tickSeconds; i++) {
    r.twin.update(r.sim.step().msg)
    const s = r.twin.snapshot()!
    seen.add(`cause:${s.causes[0]!.id}`)
    s.alerts.forEach((a) => seen.add(`alert:${a.id}`))
    if (s.air.status === 'faulty') seen.add(`air:${s.air.type}`)
    if (s.core?.status === 'faulty') seen.add(`core:${s.core.type}`)
  }
  return [...seen].sort()
}

describe('demo fault buttons', () => {
  it.each([
    ['Door open 5 min', 5, 'cause:door'],
    ['Compressor wear +0.3', 90, 'cause:compressor'],
    ['Power cut 10 min', 10, 'alert:power'],
    ['Insulation +50%', 90, 'cause:insulation'],
    ['Air probe stuck', 10, 'air:stuck'],
    ['Air probe drift', 90, 'air:drift'],
    ['Core probe dropout', 2, 'core:dropout'],
  ])('%s is detected', (label, minutes, expected) => {
    const seen = press(label, minutes)
    process.stdout.write(`${label}: ${seen.join(' ')}\n`)
    expect(seen).toContain(expected)
  })
})
