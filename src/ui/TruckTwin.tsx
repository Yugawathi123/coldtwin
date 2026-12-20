import { Area, Line, ReferenceLine } from 'recharts'
import { injections, params } from '../data'
import type { Snapshot } from '../decision/pipeline'
import { useStore } from '../store/useStore'
import s from './App.module.css'
import { Card, Confidence, Demo, Status, clock, useTruck } from './common'
import { TimeChart } from './TimeChart'

/** teal inside the limits, amber close to them, red outside */
function tempColor(t: number, minC: number, maxC: number) {
  if (t < minC || t > maxC) return '#fca5a5'
  return t < minC + 0.5 || t > maxC - 0.5 ? '#fcd34d' : '#99f6e4'
}

function Compartment({ snap }: { snap: Snapshot }) {
  const minC = Math.max(...snap.shelf.map((x) => x.product.minC))
  const maxC = Math.min(...snap.shelf.map((x) => x.product.maxC))
  const { tCore, tAir } = snap.estimate
  return (
    <>
      <p>
        Pallet temperatures: <span className={s.demo}>Interpolated, not measured</span>
      </p>
      <svg viewBox="0 0 440 190" width="100%" role="img" aria-label="Estimated pallet temperatures, top view">
        <rect x="50" y="10" width="340" height="170" rx="6" fill="#f8fafc" stroke="#64748b" strokeWidth="3" />
        {params.ui.doorEndAirWeights.map((w, col) =>
          [0, 1, 2].map((row) => {
            const t = tCore + w * (tAir - tCore)
            return (
              <g key={`${col}-${row}`}>
                <rect x={62 + col * 80} y={20 + row * 52} width="72" height="46" rx="4" fill={tempColor(t, minC, maxC)} />
                <text x={98 + col * 80} y={48 + row * 52} textAnchor="middle" fontSize="13">
                  {t.toFixed(1)}°
                </text>
              </g>
            )
          }),
        )}
        {/* refrigeration unit: spins while the compressor runs */}
        <g className={snap.msg.compressorOn ? s.fan : undefined}>
          <circle cx="24" cy="95" r="18" fill="none" stroke="#0d9488" strokeWidth="2" />
          <path d="M24 77V113M6 95H42M11 82L37 108M37 82L11 108" stroke="#0d9488" strokeWidth="2" />
        </g>
        <line
          x1="390"
          y1="40"
          x2={snap.msg.door ? 430 : 390}
          y2={snap.msg.door ? 70 : 150}
          stroke={snap.msg.door ? '#dc2626' : '#0d9488'}
          strokeWidth="6"
          className={snap.msg.door ? s.blink : undefined}
        />
      </svg>
      <div className={s.muted}>
        Compressor {snap.msg.compressorOn ? 'on' : 'off'} · Door {snap.msg.door ? 'OPEN' : 'closed'} · Core {tCore.toFixed(2)} ±{' '}
        {(2 * snap.coreSigmaC).toFixed(2)} °C
      </div>
    </>
  )
}

export function TruckTwin() {
  const truck = useTruck()!
  const inject = useStore((st) => st.inject)
  const snap = truck.snap!
  const measured = snap.history.map((h) => ({
    tMin: h.tMin,
    air: h.airC,
    core: h.coreC,
    band: [h.coreC - 2 * h.sigmaC, h.coreC + 2 * h.sigmaC],
    setpoint: h.setpointC,
    ambient: h.ambC,
  }))
  const future = snap.forecast.map((f) => ({
    tMin: (snap.history.at(-1)?.tMin ?? 0) + f.tMin,
    forecast: f.tCore,
    forecastBand: [f.tCore - 2 * f.sigmaCore, f.tCore + 2 * f.sigmaCore],
  }))
  const [top, ...others] = snap.causes
  return (
    <>
      <div className={s.grid}>
        <Card title="Compartment (top view)">
          <Compartment snap={snap} />
        </Card>
        <Card title="Cause">
          <p className={s.big}>{top!.label}</p>
          <Confidence value={top!.confidence} label="Confidence" />
          <ul>
            {top!.evidence.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
          <p>
            <b>Action:</b> {top!.action}
          </p>
          <div className={s.muted}>
            {others.slice(0, 3).map((c) => `${c.label} ${(c.confidence * 100).toFixed(0)}%`).join(' · ')}
          </div>
        </Card>
        <Card title="Alerts">
          {snap.alerts.length === 0 && <Status level="ok">No active alerts</Status>}
          {snap.alerts.map((a) => (
            <p key={a.id}>
              <Status level={a.id.startsWith('sensor') ? 'warn' : 'bad'}>{a.title}</Status>
              <br />
              {a.cause} ({(a.confidence * 100).toFixed(0)}%){a.etaMin !== null && ` · ETA ${a.etaMin} min`}
              <br />
              <span className={s.muted}>{a.action}</span>
            </p>
          ))}
        </Card>
      </div>
      <Card title="Temperatures, with ±2σ band and 60 min forecast">
        {truck.config.source === 'synthetic' ? (
          <p className={s.muted}>
            Ambient temperature, weather forecast and stops <Demo />
          </p>
        ) : (
          <p className={s.muted}>No weather or stop plan for this truck: the forecast assumes the ambient temperature stays as it is now.</p>
        )}
        <TimeChart data={[...measured, ...future]} height={340}>
          <Area dataKey="band" name="Core ±2σ" fill="#0d9488" fillOpacity={0.2} stroke="none" isAnimationActive={false} />
          <Area dataKey="forecastBand" name="Forecast ±2σ" fill="#6366f1" fillOpacity={0.15} stroke="none" isAnimationActive={false} />
          <Line dataKey="air" name="Air (measured)" stroke="#64748b" dot={false} isAnimationActive={false} />
          <Line dataKey="core" name="Core (estimated)" stroke="#0d9488" strokeWidth={2} dot={false} isAnimationActive={false} />
          <Line dataKey="forecast" name="Core forecast" stroke="#6366f1" strokeDasharray="6 4" dot={false} isAnimationActive={false} />
          <Line dataKey="setpoint" name="Setpoint" stroke="#0b1b3a" strokeDasharray="2 3" dot={false} isAnimationActive={false} />
          <Line dataKey="ambient" name="Ambient" stroke="#a78bfa" dot={false} isAnimationActive={false} />
          {truck.faults.map((f, i) => (
            <ReferenceLine key={i} x={f.tMin} stroke="#dc2626" label={{ value: i + 1, position: 'insideTop' }} />
          ))}
        </TimeChart>
        {truck.faults.length > 0 && (
          <div className={s.muted}>Injected: {truck.faults.map((f, i) => `${i + 1}. ${f.label} at ${clock(f.tMin)}`).join(' · ')}</div>
        )}
      </Card>
      {truck.config.source === 'synthetic' && (
      <Card title="Inject a fault (simulator only)">
        <div className={s.row}>
          {injections.map((i) => (
            <button key={i.label} className={s.button} disabled={truck.done} onClick={() => inject(i.label, i.fault)}>
              {i.label}
            </button>
          ))}
        </div>
      </Card>
      )}
    </>
  )
}
