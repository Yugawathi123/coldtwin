import { useState } from 'react'
import { Line } from 'recharts'
import { rate } from '../twin/shelfLife'
import s from './App.module.css'
import { Card, Status, useTruck } from './common'
import { TimeChart } from './TimeChart'
import { hasPhoto, img } from './photos'

const RISK = { Low: 'ok', Med: 'warn', High: 'bad' } as const

export function ShelfLife() {
  const snap = useTruck()!.snap!
  const [picked, setPicked] = useState(0)
  const product = (snap.shelf[picked] ?? snap.shelf[0]!).product
  // ageing speed of this product along the estimated core path (1 = reference rate)
  const curve = snap.history.map((h) => ({ tMin: h.tMin, k: rate(product, h.coreC) }))
  return (
    <>
      <Card title="Consignments">
        <div className={s.scroll}>
        <table className={s.table}>
          <thead>
            <tr>
              <th>Product</th>
              <th>Remaining shelf life, days (range)</th>
              <th>Quality risk</th>
              <th>Freeze / chill exposure</th>
            </tr>
          </thead>
          <tbody>
            {snap.shelf.map((r, i) => (
              <tr key={r.product.id}>
                <td>
                  {hasPhoto(r.product.id) && <img className={s.thumb} src={img(r.product.id)} alt="" />}
                  <button className={s.button} aria-pressed={r.product.id === product.id} onClick={() => setPicked(i)}>
                    {r.product.name}
                  </button>
                </td>
                <td>
                  <b>{r.rslDays.toFixed(1)}</b> ({r.rslLoDays.toFixed(1)}–{r.rslHiDays.toFixed(1)})
                </td>
                <td>
                  <Status level={RISK[r.risk]}>{r.risk}</Status> {r.potencyAtRisk && <Status level="bad">Potency at risk</Status>}
                </td>
                <td>
                  {r.freezeMin.toFixed(0)} / {r.chillMin.toFixed(0)} min
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </Card>
      <Card title={`Ageing rate: ${product.name}`}>
        <TimeChart data={curve} unit="×">
          <Line dataKey="k" name="Ageing rate (1 = reference)" stroke="#0d9488" dot={false} isAnimationActive={false} />
        </TimeChart>
      </Card>
    </>
  )
}
