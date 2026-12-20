import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Line } from 'recharts'
import { params } from '../data'
import type { ProbeHealth } from '../twin/sensorHealth'
import s from './App.module.css'
import { Calibrated, Card, Confidence, Status, useTruck } from './common'
import { TimeChart } from './TimeChart'
import { img } from './photos'

const LEVEL = { ok: 'ok', suspect: 'warn', faulty: 'bad' } as const

function Probe({ name, health }: { name: string; health: ProbeHealth | null }) {
  if (!health) return <p>{name}: not fitted (core temperature is estimated only)</p>
  return (
    <div>
      <p>
        {name} <Status level={LEVEL[health.status]}>{health.status}</Status> {health.type}
      </p>
      <Confidence value={health.confidence} label="Confidence in this status" />
    </div>
  )
}

export function Sensors() {
  const snap = useTruck()!.snap!
  const { spectrum, calibration: cal } = snap
  const bars = spectrum
    ? [1, 3, 5].map((h, i) => ({ hz: `${h * params.sim.mainsHz} Hz`, amps: [spectrum.h1, spectrum.h3, spectrum.h5][i] }))
    : []
  const rows = snap.history.map((h) => ({ tMin: h.tMin, air: h.resAirC, core: h.resCoreC, insulation: h.insulationIndex }))
  return (
    <>
      <div className={s.grid}>
        <Card title="Probes">
          <img className={s.hw} src={img('esp32')} alt="ESP32 development board" />
          <p className={s.muted}>Planned hardware: an ESP32 node with DS18B20 probes and a clamp-on current sensor.</p>
          <Probe name="Return-air probe" health={snap.air} />
          <Probe name="Core probe" health={snap.core} />
        </Card>
        <Card title="Compressor">
          <p className={s.big}>{snap.healthScore === null ? '—' : snap.healthScore.toFixed(2)}</p>
          <div className={s.muted}>Health score (1 = healthy), smoothed over current bursts</div>
          <p>
            THD {spectrum ? `${(spectrum.thd * 100).toFixed(1)}%` : '—'} · RMS {spectrum ? `${spectrum.irms.toFixed(2)} A` : '—'} · Duty (60
            min) {(snap.duty * 100).toFixed(0)}%
          </p>
          <p>
            Cooling capacity {(cal.coolingEfficiency * 100).toFixed(0)}% ± {(200 * cal.coolingSigma).toFixed(0)}% {cal.coolingFitted && <Calibrated />}
          </p>
        </Card>
        <Card title="Current spectrum">
          <ResponsiveContainer width="100%" height={200}>
            <BarChart data={bars}>
              <CartesianGrid stroke="#eef1f6" />
              <XAxis dataKey="hz" />
              <YAxis unit=" A" />
              <Tooltip formatter={(v) => Number(v).toFixed(3)} />
              <Bar dataKey="amps" name="Amplitude" fill="#0d9488" isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </Card>
      </div>
      <Card title="Residuals: measured minus predicted">
        <TimeChart data={rows} height={220}>
          <Line dataKey="air" name="Air residual" stroke="#64748b" dot={false} isAnimationActive={false} />
          <Line dataKey="core" name="Core residual" stroke="#0d9488" dot={false} isAnimationActive={false} />
        </TimeChart>
      </Card>
      <Card title={`Insulation index ${cal.insulationIndex.toFixed(2)} ± ${(2 * cal.insulationSigma).toFixed(2)} (above ${params.thresholds.insulationIndexDegraded} = degraded)`}>
        {cal.insulationFitted && <Calibrated />}
        <TimeChart data={rows} unit="×" height={220}>
          <Line dataKey="insulation" name="Insulation index" stroke="#0d9488" dot={false} isAnimationActive={false} />
        </TimeChart>
      </Card>
    </>
  )
}
