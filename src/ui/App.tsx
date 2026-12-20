import { lazy, Suspense, type ComponentType } from 'react'
import { params, scenarios } from '../data'
import { useStore, type Screen, type Truck } from '../store/useStore'
import s from './App.module.css'
import { LEVEL_TEXT, Status, clock, truckLevel, useTruck } from './common'
import { CREDITS, hasPhoto, img } from './photos'

interface PageSpec {
  label: string
  title: string
  intro: string
  /** banner photo, from the selected truck's fleet position and first product */
  photo: (truckIndex: number, productId: string) => string
  Page: ComponentType
}

const PAGES: Record<Screen, PageSpec> = {
  tower: {
    label: 'Control tower',
    title: 'Fleet control tower',
    intro: 'Live status, likely cause and shelf-life risk for every truck on the road.',
    photo: () => 'highway',
    Page: lazy(() => import('./ControlTower').then((m) => ({ default: m.ControlTower }))),
  },
  twin: {
    label: 'Truck twin',
    title: 'Truck twin',
    intro: 'The estimated cargo temperature, its uncertainty and the most likely cause of any problem.',
    photo: (i) => `truck-${i + 1}`,
    Page: lazy(() => import('./TruckTwin').then((m) => ({ default: m.TruckTwin }))),
  },
  shelf: {
    label: 'Shelf life',
    title: 'Shelf life',
    intro: 'Remaining life for each consignment, with a range from the temperature uncertainty.',
    photo: (i, product) => (hasPhoto(product) ? product : `truck-${i + 1}`),
    Page: lazy(() => import('./ShelfLife').then((m) => ({ default: m.ShelfLife }))),
  },
  whatif: {
    label: 'What-if',
    title: 'What-if recovery',
    intro: 'Four-hour simulations of each recovery option, ranked by shelf life saved.',
    photo: () => 'truck-3',
    Page: lazy(() => import('./WhatIf').then((m) => ({ default: m.WhatIf }))),
  },
  sensors: {
    label: 'Sensors & equipment',
    title: 'Sensors & equipment',
    intro: 'Self-checks on every probe, the compressor current spectrum and the insulation index.',
    photo: () => 'esp32',
    Page: lazy(() => import('./Sensors').then((m) => ({ default: m.Sensors }))),
  },
  passport: {
    label: 'Passport',
    title: 'Freshness Passport',
    intro: 'A tamper-evident record of the trip, chained with SHA-256 and shared by QR code.',
    photo: () => 'vaccine',
    Page: lazy(() => import('./Passport').then((m) => ({ default: m.Passport }))),
  },
  validation: {
    label: 'Validation',
    title: 'Validation',
    intro: "The twin's cargo-core estimate against the simulator's hidden true value, with and without deliberate errors.",
    photo: () => 'truck-2',
    Page: lazy(() => import('./Validation').then((m) => ({ default: m.Validation }))),
  },
  setup: {
    label: 'Fleet setup',
    title: 'Fleet setup',
    intro: 'Register trucks, choose where their data comes from and describe the cargo and products they carry.',
    photo: () => 'highway',
    Page: lazy(() => import('./Setup').then((m) => ({ default: m.Setup }))),
  },
}

function Logo() {
  return (
    <div className={s.logo}>
      <svg width="38" height="38" viewBox="0 0 38 38" aria-hidden="true">
        <rect width="38" height="38" rx="9" fill="#0d9488" />
        <path d="M19 7v24M8.6 13l20.8 12M8.6 25l20.8-12M15 9l4 4 4-4M15 29l4-4 4 4" stroke="#fff" strokeWidth="2.2" fill="none" strokeLinecap="round" />
      </svg>
      <div>
        <b>ColdTwin</b>
        <small>Reefer digital twin</small>
      </div>
    </div>
  )
}

function FleetKpis({ trucks }: { trucks: Truck[] }) {
  const count = (level: 'ok' | 'warn' | 'bad') => trucks.filter((t) => t.snap && truckLevel(t) === level).length
  const alerts = trucks.reduce((n, t) => n + (t.snap?.alerts.length ?? 0), 0)
  return (
    <div className={s.kpis}>
      {(
        [
          ['Trucks', trucks.length, `${trucks.filter((t) => t.config.source === 'mqtt').length} live, ${trucks.filter((t) => t.config.source === 'synthetic').length} simulated`],
          ['On track', count('ok'), 'No active alerts'],
          ['Need attention', count('warn') + count('bad'), `${count('bad')} at risk`],
          ['Active alerts', alerts, 'Across the fleet'],
        ] as const
      ).map(([label, value, note]) => (
        <div key={label} className={s.kpi}>
          <span>{label}</span>
          <b>{value}</b>
          <small>{note}</small>
        </div>
      ))}
    </div>
  )
}

function TruckKpis({ truck }: { truck: Truck }) {
  const snap = truck.snap!
  const level = truckLevel(truck)
  const top = snap.causes[0]!
  const worst = snap.shelf.reduce((a, b) => (b.rslDays < a.rslDays ? b : a))
  const eta = snap.excursion.etaMin
  return (
    <div className={s.kpis}>
      <div className={s.kpi}>
        <span>Status</span>
        <b>
          <Status level={level}>{LEVEL_TEXT[level]}</Status>
        </b>
        <small>
          {top.label} · {(top.confidence * 100).toFixed(0)}% confidence
        </small>
      </div>
      <div className={s.kpi}>
        <span>Cargo core (estimated)</span>
        <b>{snap.estimate.tCore.toFixed(1)} °C</b>
        <small>± {(2 * snap.coreSigmaC).toFixed(2)} °C (2σ)</small>
      </div>
      <div className={s.kpi}>
        <span>Worst shelf life</span>
        <b>{worst.rslDays.toFixed(1)} days</b>
        <small>
          {worst.rslLoDays.toFixed(1)}–{worst.rslHiDays.toFixed(1)} · {worst.product.name}
        </small>
      </div>
      <div className={s.kpi}>
        <span>Excursion forecast</span>
        <b>{eta === null ? 'None in 60 min' : eta === 0 ? 'Now' : `In ${eta} min`}</b>
        <small>{(snap.excursion.probability * 100).toFixed(0)}% probability</small>
      </div>
    </div>
  )
}

export function App() {
  const { screen, setScreen, selected, select, speed, setSpeed, paused, togglePause, loadScenario, trucks, configs } = useStore()
  const truck = useTruck()
  const spec = PAGES[screen] ?? PAGES.tower
  // three truck photos, reused in turn
  const truckIndex = Math.max(0, configs.findIndex((c) => c.truckId === selected)) % 3
  const live = truck?.config.source === 'mqtt'
  const product = truck?.snap?.shelf[0]?.product.id ?? 'banana'
  return (
    <>
      <div className={s.util}>
        <div className={s.utilIn}>
          <span className={s.live}>{live ? truck.link : paused ? 'Simulation paused' : 'Simulation running'}</span>
          {truck && <span className={s.badge}>{live ? 'Live sensor data' : 'Synthetic data'}</span>}
          <label>
            Truck{' '}
            <select value={selected} onChange={(e) => select(e.target.value)}>
              {configs.map((c) => (
                <option key={c.truckId}>{c.truckId}</option>
              ))}
            </select>
          </label>
          {truck && !live && (
          <label>
            Simulated trip{' '}
            <select value={truck.config.scenarioId} onChange={(e) => loadScenario(selected, e.target.value)}>
              {scenarios.map((sc) => (
                <option key={sc.id} value={sc.id}>
                  {sc.name}
                </option>
              ))}
            </select>
          </label>
          )}
          <span className={s.spacer} />
          <span>
            Trip time {clock(truck?.snap?.tripMin ?? 0)}
            {truck?.done ? ' (finished)' : ''}
          </span>
          {!live && (
          <>
          <div className={s.seg} role="group" aria-label="Simulation speed">
            {params.ui.speeds.map((x) => (
              <button key={x} aria-pressed={x === speed} onClick={() => setSpeed(x)}>
                {x}x
              </button>
            ))}
          </div>
          <div className={s.seg}>
            <button onClick={togglePause}>{paused ? 'Play' : 'Pause'}</button>
            <button onClick={() => truck && loadScenario(selected, truck.config.scenarioId)} disabled={!truck}>
              Restart
            </button>
          </div>
          </>
          )}
        </div>
      </div>
      <header className={s.header}>
        <div className={s.headerIn}>
          <Logo />
          <nav className={s.tabs} aria-label="Sections">
            {(Object.keys(PAGES) as Screen[]).map((id) => (
              <button key={id} aria-current={id === screen ? 'page' : undefined} onClick={() => setScreen(id)}>
                {PAGES[id].label}
              </button>
            ))}
          </nav>
        </div>
      </header>
      <section className={s.hero}>
        <img src={img(spec.photo(truckIndex, product))} alt="" />
        <div className={s.heroIn} key={screen}>
          <div className={s.crumb}>
            ColdTwin › {screen === 'tower' || screen === 'setup' || !truck ? spec.label : `${selected} › ${spec.label}`}
          </div>
          <h1>{spec.title}</h1>
          <p>{spec.intro}</p>
          {screen === 'tower' || screen === 'setup' ? <FleetKpis trucks={Object.values(trucks)} /> : truck?.snap && <TruckKpis truck={truck} />}
        </div>
      </section>
      <main className={s.page} key={screen}>
        {screen === 'setup' || truck?.snap ? (
          <Suspense fallback={<p>Loading…</p>}>
            <spec.Page />
          </Suspense>
        ) : !truck ? (
          <p>
            No trucks yet.{' '}
            <button className={s.primary} onClick={() => setScreen('setup')}>
              Add a truck
            </button>
          </p>
        ) : (
          <p>
            Waiting for the first sensor message from {truck.truckId} ({truck.link})
            {live && ` on coldtwin/${truck.truckId}/telemetry`}.
          </p>
        )}
      </main>
      <footer className={s.footer}>
        <div className={s.footerIn}>
          <p>
            ColdTwin: a digital twin of a refrigerated truck, its refrigeration unit and its cargo. Each truck is marked as simulated or live; model
            parameters are engineering estimates to be tuned against measured data.
          </p>
          <details>
            <summary>Photo credits (Wikimedia Commons)</summary>
            <ul>
              {CREDITS.map((c) => (
                <li key={c.name}>
                  <a href={c.page} target="_blank" rel="noreferrer">
                    {c.title}
                  </a>{' '}
                  by {c.author}, {c.license}
                </li>
              ))}
            </ul>
          </details>
        </div>
      </footer>
    </>
  )
}
