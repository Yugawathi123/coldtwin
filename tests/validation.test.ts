import { describe, expect, it } from 'vitest'
import { scenarios } from '../src/data'
import { addSample, emptyValidation, metrics } from '../src/store/validation'
import { runScenario } from './helpers'

describe('validation metrics', () => {
  it('computes MAE, max error and time inside the band', () => {
    const v = emptyValidation()
    addSample(v, 0, 4, 4.1, 0.1, true)
    addSample(v, 1, 4, 4.5, 0.1, false)
    expect(metrics(v).maeC).toBeCloseTo(0.3)
    expect(metrics(v).maxC).toBeCloseTo(0.5)
    expect(metrics(v).insidePct).toBe(50)
    expect(v.series).toHaveLength(1)
  })

  it('reports the twin against the truth on every scenario', () => {
    for (const s of scenarios) {
      const v = emptyValidation()
      runScenario(s.id, 360).truth.forEach((t, i) => addSample(v, i, t.tCoreC, t.coreC, t.sigmaC, false))
      const m = metrics(v)
      process.stdout.write(`${s.id}: MAE ${m.maeC.toFixed(3)} max ${m.maxC.toFixed(3)} inside ${m.insidePct.toFixed(1)}%\n`)
      expect(m.maeC).toBeLessThan(1)
    }
  }, 60000)
})
