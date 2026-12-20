import { expect, it } from 'vitest'
import { params as p } from '../src/data'
import { drawMismatch } from '../src/sim/model'
import { allRows, overall, type Row } from '../src/validation/stress'

it('draws starting errors between 15 and 25%', () => {
  for (let seed = 0; seed < 50; seed++)
    for (const f of Object.values(drawMismatch(seed).start)) {
      expect(Math.abs(f - 1)).toBeGreaterThanOrEqual(p.stress.startErrorMin)
      expect(Math.abs(f - 1)).toBeLessThanOrEqual(p.stress.startErrorMax)
    }
})

// report seeds are separate from the seeds the uncertainty was tuned on (20000 and up)
it('keeps a calibrated band under model mismatch', () => {
  const rows = [...allRows()]
  const pct = (x: [number, number]) => x.map((v) => (100 * v).toFixed(0)).join('->')
  const line = (name: string, r: ReturnType<typeof overall>) =>
    `${name}: MAE ${r.maeC.toFixed(3)} uncalibrated ${r.maeUncalibratedC.toFixed(3)} max ${r.maxC.toFixed(3)} inside ${r.insidePct.toFixed(1)}%`
  for (const stress of [false, true])
    for (const probe of [true, false]) {
      const group: Row[] = rows.filter((r) => r.stress === stress && r.row.coreProbe === probe).map((r) => r.row)
      for (const r of group) process.stdout.write(`${line(r.trip, r)} UA ${pct(r.uaError)} Q ${pct(r.qCoolError)}\n`)
      const all = overall(group)
      process.stdout.write(`${line(`== stress=${stress} probe=${probe}`, all)}\n`)
      if (stress) {
        expect(all.insidePct).toBeGreaterThan(90)
        expect(all.insidePct).toBeLessThan(98)
        expect(all.maeUncalibratedC).toBeGreaterThanOrEqual(all.maeC - 0.005)
      }
    }
}, 400000)
