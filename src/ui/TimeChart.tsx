import type { ReactNode } from 'react'
import { CartesianGrid, ComposedChart, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { clock } from './common'

/** time on x, °C (or the given unit) on y */
export function TimeChart({ data, unit = '°C', height = 280, children }: { data: object[]; unit?: string; height?: number; children: ReactNode }) {
  return (
    <ResponsiveContainer width="100%" height={height}>
      <ComposedChart data={data} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
        <CartesianGrid stroke="#eef1f6" />
        <XAxis dataKey="tMin" type="number" domain={['dataMin', 'dataMax']} tickFormatter={clock} />
        <YAxis unit={` ${unit}`} width={64} domain={['auto', 'auto']} tickFormatter={(v: number) => String(+v.toFixed(2))} />
        <Tooltip
          labelFormatter={(t) => clock(Number(t))}
          formatter={(v) => (Array.isArray(v) ? v.map((x) => Number(x).toFixed(2)).join(' to ') : Number(v).toFixed(2))}
        />
        <Legend />
        {children}
      </ComposedChart>
    </ResponsiveContainer>
  )
}
