import type { ReactNode } from 'react'
import { useStore, type Truck } from '../store/useStore'
import s from './App.module.css'

export const useTruck = (): Truck | undefined => useStore((st) => st.trucks[st.selected])

export const clock = (tMin: number) => `${Math.floor(tMin / 60)}:${String(Math.floor(tMin % 60)).padStart(2, '0')}`

/** marks made-up routes, weather and cold stores */
export const Demo = () => <span className={s.demo}>Demo data</span>

export const Calibrated = () => <Status level="ok">Calibrated from data</Status>

export function Card({ title, demo, children }: { title: string; demo?: boolean; children: ReactNode }) {
  return (
    <section className={s.card}>
      <h2>
        {title} {demo && <Demo />}
      </h2>
      {children}
    </section>
  )
}

export function Status({ level, children }: { level: 'ok' | 'warn' | 'bad'; children: ReactNode }) {
  return <span className={s[level]}>{children}</span>
}

export function Confidence({ value, label }: { value: number; label: string }) {
  return (
    <div>
      <div className={s.muted}>
        {label}: {(value * 100).toFixed(0)}%
      </div>
      <div className={s.bar} role="meter" aria-label={label} aria-valuenow={Math.round(value * 100)}>
        <div style={{ width: `${value * 100}%` }} />
      </div>
    </div>
  )
}

export const truckLevel = (t: Truck): 'ok' | 'warn' | 'bad' => {
  const ids = t.snap?.alerts.map((a) => a.id) ?? []
  if (ids.some((id) => id === 'excursion' || id === 'compressor' || id === 'power')) return 'bad'
  return ids.length ? 'warn' : 'ok'
}
export const LEVEL_TEXT = { ok: 'On track', warn: 'Attention', bad: 'At risk' }
