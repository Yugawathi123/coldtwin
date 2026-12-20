import { demoColdStores, params, productById, routes, scenarioById } from '../src/data'
import { TwinPipeline } from '../src/decision/pipeline'
import { createSim, type Truth } from '../src/sim/model'

export function runScenario(id: string, minutes: number) {
  const s = scenarioById(id)
  const sim = createSim(s, 't')
  const twin = new TwinPipeline({
    cargo: s.cargo.map((c) => ({ ...productById(c.product), massKg: c.massKg })),
    stops: routes[s.route]!.stops,
    ambient: s.ambient,
    coldStores: demoColdStores,
  })
  const alerts = new Map<string, number>()
  const truth: (Truth & { coreC: number; sigmaC: number })[] = []
  for (let i = 0; i < (minutes * 60) / params.tickSeconds; i++) {
    const tick = sim.step()
    twin.update(tick.msg)
    const snap = twin.snapshot()!
    for (const a of snap.alerts) if (!alerts.has(a.id)) alerts.set(a.id, snap.tripMin)
    truth.push({ ...tick.truth, coreC: snap.estimate.tCore, sigmaC: snap.coreSigmaC })
  }
  return { twin, sim, snap: twin.snapshot()!, alerts, truth }
}
