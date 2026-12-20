import { params } from '../data'
import type { CommandMessage, FaultSpec, Product, Scenario } from '../types'
import { createSim, type Tick } from './model'

export type ToWorker =
  | { type: 'start'; scenario: Scenario; products: Product[]; truckId: string; speed: number }
  | { type: 'speed'; speed: number }
  | { type: 'pause'; paused: boolean }
  | { type: 'command'; cmd: CommandMessage }
  | { type: 'inject'; fault: FaultSpec }

export type FromWorker = { type: 'batch'; ticks: Tick[]; done: boolean }

const PERIOD_MS = 100
let sim: ReturnType<typeof createSim> | null = null
let speed = 1
let paused = false
let owedS = 0

self.onmessage = (e: MessageEvent<ToWorker>) => {
  const m = e.data
  if (m.type === 'start') {
    sim = createSim(m.scenario, m.truckId, undefined, m.products)
    speed = m.speed
  } else if (m.type === 'speed') speed = m.speed
  else if (m.type === 'pause') paused = m.paused
  else if (m.type === 'command') sim?.setSetpoint(m.cmd.valueC)
  else sim?.inject(m.fault)
}

setInterval(() => {
  if (!sim || paused || sim.done) return
  owedS += (speed * PERIOD_MS) / 1000
  const ticks: Tick[] = []
  while (owedS >= params.tickSeconds && !sim.done) {
    ticks.push(sim.step())
    owedS -= params.tickSeconds
  }
  if (ticks.length) self.postMessage({ type: 'batch', ticks, done: sim.done } satisfies FromWorker)
}, PERIOD_MS)
