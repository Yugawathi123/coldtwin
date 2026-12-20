import { Area, Line } from 'recharts'
import { params } from '../data'
import { useStore } from '../store/useStore'
import s from './App.module.css'
import { Card, Demo, useTruck } from './common'
import { TimeChart } from './TimeChart'

const COLORS = { continue: '#64748b', precool: '#0d9488', reorder: '#a16207', divert: '#6366f1', doors: '#0b1b3a' }

export function WhatIf() {
  const truck = useTruck()!
  const apply = useStore((st) => st.applySetpoint)
  const setScreen = useStore((st) => st.setScreen)
  const { options, tripMin, shelf, coldStore } = truck.snap!
  // options share a 1-minute grid, except where a shorter path (diversion) repeats a minute
  const rows = new Map<number, Record<string, number | number[]>>()
  for (const o of options)
    for (const p of o.points) {
      const row = rows.get(p.tMin) ?? { tMin: tripMin + p.tMin }
      row[o.id] = p.tCore
      if (o.id === 'continue') row.band = [p.tCore - 2 * p.sigmaCore, p.tCore + 2 * p.sigmaCore]
      rows.set(p.tMin, row)
    }
  return (
    <>
      <Card title="Predicted cargo core over the next 4 hours">
        {truck.config.source === 'synthetic' && (
          <p className={s.muted}>
            Uses the simulated route, stops and weather <Demo />
          </p>
        )}
        <TimeChart data={[...rows.values()].sort((a, b) => Number(a.tMin) - Number(b.tMin))} height={320}>
          <Area dataKey="band" name="Continue ±2σ" fill="#64748b" fillOpacity={0.15} stroke="none" isAnimationActive={false} />
          {options.map((o) => (
            <Line key={o.id} dataKey={o.id} name={o.label} stroke={COLORS[o.id]} dot={false} connectNulls isAnimationActive={false} />
          ))}
        </TimeChart>
      </Card>
      <div className={s.grid}>
        {options.map((o, i) => (
          <Card key={o.id} title={`${i + 1}. ${o.label}`} demo={o.id === 'divert' && coldStore?.demo}>
            <p>{o.note}</p>
            <p>
              Shelf life saved: <b>{(o.savedDays * 24).toFixed(1)} h</b> · Extra time: <b>{o.extraMin} min</b>
            </p>
            <p className={s.muted}>
              {o.rslDays.map((d, j) => `${shelf[j]!.product.name}: ${d.toFixed(1)} days`).join(' · ')}
              <br />
              Core at 4 h: {o.points.at(-1)!.tCore.toFixed(2)} ± {(2 * o.points.at(-1)!.sigmaCore).toFixed(2)} °C
            </p>
            <button
              className={s.button}
              disabled={o.setpointC === null || truck.done}
              onClick={() => apply(o.setpointC!, 'pre-cool before predicted heat load')}
            >
              {o.id === 'precool' ? 'Apply' : 'Advisory only'}
            </button>
          </Card>
        ))}
        {!coldStore && (
          <Card title="Divert to a cold store">
            <p>
              <b>No cold store data</b>
            </p>
            <p className={s.muted}>
              Enter cold stores in Fleet setup to see this option. The truck must report its GPS position and be within {params.whatIf.horizonMin / 60} hours
              of one.
            </p>
            <button className={s.button} onClick={() => setScreen('setup')}>
              Open Fleet setup
            </button>
          </Card>
        )}
      </div>
    </>
  )
}
