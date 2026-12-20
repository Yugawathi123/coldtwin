import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { useEffect, useRef } from 'react'
import { routes, scenarios } from '../data'
import { useStore } from '../store/useStore'
import s from './App.module.css'
import { Card, LEVEL_TEXT, Status, truckLevel } from './common'
import { img } from './photos'

const LEVEL_COLOR = { ok: '#16a34a', warn: '#d97706', bad: '#dc2626' }

const INDIA: L.LatLngTuple = [21, 79]

function RouteMap({ simulated }: { simulated: boolean }) {
  const trucks = useStore((st) => st.trucks)
  const el = useRef<HTMLDivElement>(null)
  const map = useRef<L.Map | null>(null)
  const markers = useRef<L.LayerGroup | null>(null)
  const placed = useRef(false)

  useEffect(() => {
    const m = L.map(el.current!).setView(INDIA, 5)
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap contributors' }).addTo(m)
    markers.current = L.layerGroup().addTo(m)
    map.current = m
    placed.current = false
    return () => void m.remove()
  }, [])

  // the planned route is made up, so it is drawn only while a simulated truck uses it
  useEffect(() => {
    if (!simulated) return
    const lines = Object.values(routes).map((r) => L.polyline(r.points as [number, number][], { color: '#0d9488', dashArray: '6 6' }).addTo(map.current!))
    map.current!.fitBounds(L.featureGroup(lines).getBounds(), { padding: [20, 20], animate: false })
    placed.current = true
    return () => lines.forEach((l) => l.remove())
  }, [simulated])

  useEffect(() => {
    markers.current?.clearLayers()
    for (const t of Object.values(trucks)) {
      const msg = t.snap?.msg
      if (!msg || msg.lat === null || msg.lon === null) continue
      if (!placed.current) {
        map.current!.setView([msg.lat, msg.lon], 10, { animate: false })
        placed.current = true
      }
      L.circleMarker([msg.lat, msg.lon], { radius: 9, color: '#fff', fillOpacity: 1, fillColor: LEVEL_COLOR[truckLevel(t)] })
        .bindTooltip(t.truckId)
        .addTo(markers.current!)
      // the path actually travelled, from GPS on live trucks
      const track = t.snap!.track
      if (track.length > 1) L.polyline(track, { color: LEVEL_COLOR[truckLevel(t)], weight: 3, opacity: 0.6 }).addTo(markers.current!)
    }
  }, [trucks])

  return <div ref={el} className={s.map} />
}

const PILLARS = [
  [
    'Sense',
    'Air, cargo-core and ambient probes, the door switch and compressor current arrive every 5 seconds.',
    'M10 14V4a2 2 0 1 1 4 0v10a4 4 0 1 1-4 0ZM12 9v6',
  ],
  [
    'Estimate',
    'A Kalman filter estimates the cargo core with a ±2σ band, calibrates insulation and cooling online and checks every probe.',
    'M3 17l5-6 4 3 4-7 5 6M3 21h18',
  ],
  [
    'Decide',
    'Root cause with a confidence, ranked recovery options and a tamper-evident Freshness Passport.',
    'M12 3l8 4v5c0 5-3.5 8-8 9-4.5-1-8-4-8-9V7l8-4ZM8.5 12l2.5 2.5 4.5-5',
  ],
] as const

export function ControlTower() {
  const { trucks, select, setScreen, configs } = useStore()
  const simulated = configs.some((c) => c.source === 'synthetic')
  return (
    <>
      <div className={s.grid}>
        {configs.map(({ truckId }, index) => {
          const t = trucks[truckId]
          const snap = t?.snap
          if (!t || !snap) return <section key={truckId} className={`${s.card} ${s.fleet}`}><div className={s.body}>{truckId}: {t?.link ?? 'starting'}</div></section>
          const top = snap.causes[0]!
          const worst = snap.shelf.reduce((a, b) => (b.rslDays < a.rslDays ? b : a))
          return (
            <article key={truckId} className={`${s.card} ${s.fleet}`}>
              <figure className={s.photo}>
                <img src={img(`truck-${(index % 3) + 1}`)} alt="" />
                <figcaption>
                  <span>
                    <b>{truckId}</b>
                    <br />
                    {t.config.source === 'mqtt' ? 'Live sensors' : `Simulated: ${scenarios.find((sc) => sc.id === t.config.scenarioId)?.name}`}
                  </span>
                  <Status level={truckLevel(t)}>{LEVEL_TEXT[truckLevel(t)]}</Status>
                </figcaption>
              </figure>
              <div className={s.body}>
              <p>
                Top cause: <b>{top.label}</b> ({(top.confidence * 100).toFixed(0)}% confidence)
              </p>
              <p>
                Worst shelf life: <b>{worst.rslDays.toFixed(1)} days</b> ({worst.rslLoDays.toFixed(1)}–{worst.rslHiDays.toFixed(1)}),{' '}
                {worst.product.name}
              </p>
              <p>
                Excursion:{' '}
                <b>{snap.excursion.etaMin === null ? 'none in 60 min' : snap.excursion.etaMin === 0 ? 'now' : `in ${snap.excursion.etaMin} min`}</b>{' '}
                ({(snap.excursion.probability * 100).toFixed(0)}% probability)
              </p>
              <button
                className={s.button}
                onClick={() => {
                  select(truckId)
                  setScreen('twin')
                }}
              >
                Open twin
              </button>
              </div>
            </article>
          )
        })}
      </div>
      <Card title="Route and positions" demo={simulated}>
        <RouteMap simulated={simulated} />
        {simulated && <p className={s.muted}>The dashed route and the positions of simulated trucks are demo data.</p>}
      </Card>
      <Card title="How the twin works">
        <div className={s.pillars}>
          {PILLARS.map(([title, text, path]) => (
            <div key={title} className={s.pillar}>
              <span className={s.icon}>
                <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <path d={path} />
                </svg>
              </span>
              <h3>{title}</h3>
              <p>{text}</p>
            </div>
          ))}
        </div>
      </Card>
    </>
  )
}
