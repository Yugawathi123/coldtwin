import { useState } from 'react'
import { demoColdStores, parameterInfo, parameterValue, params, scenarios } from '../data'
import { newTruck, scenarioDefaults, setpointWarnings, validateColdStore, validateProduct, validateTruck, type TruckConfig } from '../store/setup'
import { useCatalogue, useStore } from '../store/useStore'
import { validateWebhook } from '../store/webhook'
import type { ColdStore, Product, ValueConfidence } from '../types'
import s from './App.module.css'
import { Calibrated, Card, Demo, Status, useTruck } from './common'

type Draft = Omit<TruckConfig, 'cargo' | 'setpointC'> & { cargo: { product: string; massKg: string }[]; setpointC: string }

// Number('') is 0: a blank box must fail validation instead
const num = (v: string | undefined) => (v === undefined || v.trim() === '' ? NaN : Number(v))
const optional = (v: string | undefined) => (v === undefined || v.trim() === '' ? undefined : Number(v))

const toDraft = (c: TruckConfig): Draft => ({
  ...c,
  setpointC: String(c.setpointC),
  cargo: c.cargo.map((l) => ({ product: l.product, massKg: String(l.massKg) })),
})
const fromDraft = (d: Draft): TruckConfig => ({
  ...d,
  setpointC: num(d.setpointC),
  cargo: d.cargo.map((l) => ({ product: l.product, massKg: num(l.massKg) })),
})

function Errors({ errors }: { errors: string[] }) {
  if (!errors.length) return null
  return (
    <ul className={s.errors} role="alert">
      {errors.map((e) => (
        <li key={e}>{e}</li>
      ))}
    </ul>
  )
}

function TruckForm({ initial, original, onDone }: { initial: TruckConfig; original: string | null; onDone: () => void }) {
  const { configs, saveTruck } = useStore()
  const catalogue = useCatalogue()
  const [d, setD] = useState(() => toDraft(initial))
  const [tried, setTried] = useState(false)
  const config = fromDraft(d)
  const errors = validateTruck(config, configs.map((c) => c.truckId).filter((id) => id !== original), catalogue)
  const warnings = errors.length ? [] : setpointWarnings(config, catalogue)
  const set = (change: Partial<Draft>) => setD({ ...d, ...change })
  const setLine = (i: number, change: Partial<Draft['cargo'][number]>) =>
    set({ cargo: d.cargo.map((l, j) => (j === i ? { ...l, ...change } : l)) })
  const save = () => {
    setTried(true)
    if (errors.length) return
    saveTruck(config, original)
    onDone()
  }
  return (
    <Card title={original ? `Edit ${original}` : 'Add a truck'}>
      <div className={s.form}>
        <label className={s.field}>
          Truck ID
          <input value={d.truckId} onChange={(e) => set({ truckId: e.target.value.trim() })} placeholder="TN-01-RF-0004" autoFocus />
        </label>
        <label className={s.field}>
          Data source
          <select value={d.source} onChange={(e) => set({ source: e.target.value as TruckConfig['source'] })}>
            <option value="synthetic">Simulator (synthetic data)</option>
            <option value="mqtt">Live sensors (ESP32 over MQTT)</option>
          </select>
        </label>
        {d.source === 'synthetic' ? (
          <label className={s.field}>
            <span>
              Simulated trip: route, weather and faults <Demo />
            </span>
            <select value={d.scenarioId} onChange={(e) => setD(toDraft({ ...config, ...scenarioDefaults(e.target.value) }))}>
              {scenarios.map((sc) => (
                <option key={sc.id} value={sc.id}>
                  {sc.name}
                </option>
              ))}
            </select>
            <small className={s.muted}>Picking a trip fills in its usual cargo and setpoint; change them below.</small>
          </label>
        ) : (
          <label className={s.field}>
            MQTT broker, WebSocket URL
            <input value={d.brokerUrl} onChange={(e) => set({ brokerUrl: e.target.value.trim() })} placeholder="wss://broker.example.com:8884/mqtt" />
            <small className={s.muted}>
              Reads coldtwin/{d.truckId || '<truck ID>'}/telemetry and sends setpoint advice to coldtwin/{d.truckId || '<truck ID>'}/cmd.
            </small>
          </label>
        )}
        <label className={s.field}>
          Setpoint, °C
          <input type="number" step="0.1" value={d.setpointC} onChange={(e) => set({ setpointC: e.target.value })} />
        </label>
        {d.source === 'synthetic' && (
          <label className={s.check}>
            <input type="checkbox" checked={d.coreProbe} onChange={(e) => set({ coreProbe: e.target.checked })} /> Simulate a core probe in one
            pallet
          </label>
        )}
      </div>
      <h3 className={s.sub}>Cargo</h3>
      {d.cargo.map((l, i) => (
        <div key={i} className={`${s.row} ${s.line}`}>
          <select aria-label={`Consignment ${i + 1} product`} value={l.product} onChange={(e) => setLine(i, { product: e.target.value })}>
            {catalogue.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <input
            aria-label={`Consignment ${i + 1} mass, kg`}
            type="number"
            min="1"
            value={l.massKg}
            onChange={(e) => setLine(i, { massKg: e.target.value })}
          />
          kg
          <button className={s.button} onClick={() => set({ cargo: d.cargo.filter((_, j) => j !== i) })}>
            Remove
          </button>
        </div>
      ))}
      <button className={s.button} onClick={() => set({ cargo: [...d.cargo, { product: catalogue[0]!.id, massKg: '' }] })}>
        Add a consignment
      </button>
      {tried && <Errors errors={errors} />}
      {warnings.map((w) => (
        <p key={w}>
          <Status level="warn">Check</Status> {w}
        </p>
      ))}
      <div className={`${s.row} ${s.actions}`}>
        <button className={s.primary} onClick={save}>
          {original ? 'Save and restart the trip' : 'Add and start the trip'}
        </button>
        <button className={s.button} onClick={onDone}>
          Cancel
        </button>
      </div>
    </Card>
  )
}

const PRODUCT_FIELDS: [keyof Product, string, boolean][] = [
  ['setpointC', 'Setpoint, °C', true],
  ['minC', 'Lowest safe temperature, °C', true],
  ['maxC', 'Highest safe temperature, °C', true],
  ['shelfLifeRefDays', 'Shelf life at setpoint, days', true],
  ['q10', 'Q10: how many times faster it ages per +10 °C', true],
  ['respirationWPerKg', 'Respiration heat, W/kg (0 if none)', true],
  ['chillLimitC', 'Chilling injury below, °C', false],
  ['chillPenaltyPerC', 'Chilling penalty per °C below', false],
  ['freezeLimitC', 'Freezes below, °C', false],
  ['freezeToleranceMin', 'Freezing allowed, minutes', false],
]

function ProductForm({ onDone }: { onDone: () => void }) {
  const addProduct = useStore((st) => st.addProduct)
  const catalogue = useCatalogue()
  const [d, setD] = useState<Partial<Record<keyof Product, string>>>({ respirationWPerKg: '0' })
  const [tried, setTried] = useState(false)
  const product: Product = {
    id: '',
    name: (d.name ?? '').trim(),
    setpointC: num(d.setpointC),
    tRefC: num(d.setpointC),
    minC: num(d.minC),
    maxC: num(d.maxC),
    q10: num(d.q10),
    shelfLifeRefDays: num(d.shelfLifeRefDays),
    respirationWPerKg: num(d.respirationWPerKg),
    chillLimitC: optional(d.chillLimitC),
    chillPenaltyPerC: optional(d.chillPenaltyPerC),
    freezeLimitC: optional(d.freezeLimitC),
    freezeToleranceMin: optional(d.freezeToleranceMin),
  }
  const errors = validateProduct(product, catalogue)
  const save = () => {
    setTried(true)
    if (errors.length) return
    addProduct({ ...product, id: `custom-${Date.now().toString(36)}` })
    onDone()
  }
  return (
    <Card title="Add a product">
      <div className={s.form}>
        <label className={s.field}>
          Name
          <input value={d.name ?? ''} onChange={(e) => setD({ ...d, name: e.target.value })} placeholder="Grapes" autoFocus />
        </label>
        {PRODUCT_FIELDS.map(([key, label, required]) => (
          <label key={key} className={s.field}>
            {label}
            {!required && <small className={s.muted}> (optional)</small>}
            <input type="number" step="any" value={d[key] ?? ''} onChange={(e) => setD({ ...d, [key]: e.target.value })} />
          </label>
        ))}
      </div>
      <p className={s.muted}>Take values from a trusted source such as USDA Handbook 66 or the manufacturer's storage guidance.</p>
      {tried && <Errors errors={errors} />}
      <div className={`${s.row} ${s.actions}`}>
        <button className={s.primary} onClick={save}>
          Add to catalogue
        </button>
        <button className={s.button} onClick={onDone}>
          Cancel
        </button>
      </div>
    </Card>
  )
}

/** source, confidence and a blank reference for one value, as three table cells */
function Provenance({ id, label, source, confidence }: { id: string; label: string; source: string; confidence: ValueConfidence }) {
  const saved = useStore((st) => st.references[id])
  const setReference = useStore((st) => st.setReference)
  const now = saved ?? { reference: '', confidence }
  return (
    <>
      <td>{source}</td>
      <td>
        <select
          className={s.input}
          aria-label={`Confidence in ${label}`}
          value={now.confidence}
          onChange={(e) => setReference(id, { ...now, confidence: e.target.value as ValueConfidence })}
        >
          <option value="low">Low</option>
          <option value="medium">Medium</option>
          <option value="high">High</option>
        </select>
      </td>
      <td>
        <input
          className={s.input}
          aria-label={`Your reference for ${label}`}
          value={now.reference}
          placeholder="Blank: not checked yet"
          onChange={(e) => setReference(id, { ...now, reference: e.target.value })}
        />
      </td>
    </>
  )
}

function TruckParameters() {
  const truck = useTruck()
  const cal = truck?.snap?.calibration
  const fitted: Record<string, string | false | undefined> = {
    uaWall0WPerK: cal?.insulationFitted && `${cal.uaWallWPerK.toFixed(0)} ± ${(2 * cal.insulationSigma * params.uaWall0WPerK).toFixed(0)} W/K`,
    'refrigeration.qCoolNomW': cal?.coolingFitted && `${cal.qCoolW.toFixed(0)} ± ${(2 * cal.coolingSigma * params.refrigeration.qCoolNomW).toFixed(0)} W`,
  }
  return (
    <Card title="Truck parameters">
      <p className={s.muted}>
        Starting values used for every truck. The twin fits insulation and cooling capacity to each truck while it drives; fitted values are shown for{' '}
        {truck?.truckId ?? 'the selected truck'}. When you check a value, note your reference and raise its confidence.
      </p>
      <div className={s.scroll}>
        <table className={s.table}>
          <thead>
            <tr>
              <th>Parameter</th>
              <th>Value</th>
              <th>Fitted on this trip</th>
              <th>Source</th>
              <th>Confidence</th>
              <th>Your reference</th>
            </tr>
          </thead>
          <tbody>
            {parameterInfo.map((x) => (
              <tr key={x.path}>
                <td>{x.label}</td>
                <td>
                  {String(parameterValue(x.path))} {x.unit}
                </td>
                <td>
                  {fitted[x.path] ? (
                    <>
                      {fitted[x.path]} <Calibrated />
                    </>
                  ) : (
                    '—'
                  )}
                </td>
                <Provenance id={`param:${x.path}`} label={x.label} source={x.source} confidence={x.confidence} />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

function Webhook() {
  const { webhookUrl, webhookStatus, setWebhook, testWebhook } = useStore()
  const [draft, setDraft] = useState(webhookUrl)
  const [tried, setTried] = useState(false)
  const url = draft.trim()
  const errors = validateWebhook(url)
  const save = () => {
    setTried(true)
    if (!errors.length) setWebhook(url)
  }
  return (
    <Card title="Alert webhook">
      <p>{webhookUrl ? <Status level="ok">Configured</Status> : <span className={s.badge}>Optional, not configured</span>}</p>
      <p className={s.muted}>
        Sends a JSON message to your URL when an alert fires on any truck, so a service there can pass it on by WhatsApp or SMS. Alerts are sent only
        while this dashboard is open. Simulated alerts are marked "synthetic".
      </p>
      <label className={s.field}>
        Webhook URL
        <input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="https://example.com/coldtwin-alerts" />
      </label>
      {tried && <Errors errors={errors} />}
      <div className={`${s.row} ${s.actions}`}>
        <button className={s.primary} disabled={url === webhookUrl} onClick={save}>
          Save webhook
        </button>
        <button className={s.button} disabled={!webhookUrl} onClick={testWebhook}>
          Send a test alert
        </button>
        <button
          className={s.button}
          disabled={!webhookUrl}
          onClick={() => {
            setDraft('')
            setWebhook('')
          }}
        >
          Remove
        </button>
        <span role="status">{webhookStatus}</span>
      </div>
    </Card>
  )
}

function ColdStores() {
  const { coldStores, saveColdStore, removeColdStore } = useStore()
  const [form, setForm] = useState<{ name: string; lat: string; lon: string; original: string | null } | null>(null)
  const [tried, setTried] = useState(false)
  const store: ColdStore = { name: (form?.name ?? '').trim(), lat: num(form?.lat), lon: num(form?.lon) }
  const errors = validateColdStore(store, coldStores.map((c) => c.name).filter((n) => n !== form?.original))
  const open = (f: typeof form) => {
    setTried(false)
    setForm(f)
  }
  const save = () => {
    setTried(true)
    if (errors.length) return
    saveColdStore(store, form!.original)
    setForm(null)
  }
  return (
    <Card title="Cold stores">
      <p className={s.muted}>Places a truck can divert to in What-if. Live trucks are only offered the stores entered here.</p>
      <div className={s.scroll}>
        <table className={s.table}>
          <thead>
            <tr>
              <th>Name</th>
              <th>Latitude</th>
              <th>Longitude</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {coldStores.map((c) => (
              <tr key={c.name}>
                <td>
                  <b>{c.name}</b>
                </td>
                <td>{c.lat}</td>
                <td>{c.lon}</td>
                <td>
                  <div className={s.row}>
                    <button className={s.button} onClick={() => open({ name: c.name, lat: String(c.lat), lon: String(c.lon), original: c.name })}>
                      Edit
                    </button>
                    <button className={s.button} onClick={() => confirm(`Remove ${c.name}?`) && removeColdStore(c.name)}>
                      Remove
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {demoColdStores.map((c) => (
              <tr key={`demo-${c.name}`}>
                <td>
                  {c.name} <Demo />
                </td>
                <td>{c.lat}</td>
                <td>{c.lon}</td>
                <td className={s.muted}>Simulated trucks only</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {form ? (
        <>
          <h3 className={s.sub}>{form.original ? `Edit ${form.original}` : 'Add a cold store'}</h3>
          <div className={s.form}>
            <label className={s.field}>
              Store name
              <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus />
            </label>
            <label className={s.field}>
              Latitude
              <input type="number" step="any" value={form.lat} onChange={(e) => setForm({ ...form, lat: e.target.value })} />
            </label>
            <label className={s.field}>
              Longitude
              <input type="number" step="any" value={form.lon} onChange={(e) => setForm({ ...form, lon: e.target.value })} />
            </label>
          </div>
          {tried && <Errors errors={errors} />}
          <div className={`${s.row} ${s.actions}`}>
            <button className={s.primary} onClick={save}>
              Save cold store
            </button>
            <button className={s.button} onClick={() => setForm(null)}>
              Cancel
            </button>
          </div>
        </>
      ) : (
        <div className={`${s.row} ${s.actions}`}>
          <button className={s.primary} onClick={() => open({ name: '', lat: '', lon: '', original: null })}>
            Add a cold store
          </button>
        </div>
      )}
    </Card>
  )
}

export function Setup() {
  const { configs, trucks, customProducts, removeTruck, removeProduct, select, setScreen } = useStore()
  const catalogue = useCatalogue()
  const [form, setForm] = useState<{ config: TruckConfig; original: string | null } | null>(null)
  const [addingProduct, setAddingProduct] = useState(false)
  const name = (id: string) => catalogue.find((p) => p.id === id)?.name ?? `${id} (missing)`
  const usedBy = (id: string) => configs.filter((c) => c.cargo.some((l) => l.product === id)).map((c) => c.truckId)
  return (
    <>
      {form && <TruckForm key={form.original ?? 'new'} initial={form.config} original={form.original} onDone={() => setForm(null)} />}
      <Card title="Trucks">
        {configs.length === 0 ? (
          <p>No trucks yet. Add one to start a trip.</p>
        ) : (
          <div className={s.scroll}>
          <table className={s.table}>
            <thead>
              <tr>
                <th>Truck</th>
                <th>Data source</th>
                <th>Cargo</th>
                <th>Setpoint</th>
                <th>Link</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {configs.map((c) => (
                <tr key={c.truckId}>
                  <td>
                    <b>{c.truckId}</b>
                  </td>
                  <td>
                    {c.source === 'synthetic'
                      ? `Simulator: ${scenarios.find((sc) => sc.id === c.scenarioId)?.name ?? c.scenarioId}`
                      : `Live MQTT: ${c.brokerUrl}`}
                  </td>
                  <td>{c.cargo.map((l) => `${name(l.product)}, ${l.massKg} kg`).join(' · ')}</td>
                  <td>{c.setpointC} °C</td>
                  <td>{trucks[c.truckId]?.link ?? '—'}</td>
                  <td>
                    <div className={s.row}>
                      <button
                        className={s.button}
                        onClick={() => {
                          select(c.truckId)
                          setScreen('twin')
                        }}
                      >
                        Open twin
                      </button>
                      <button className={s.button} onClick={() => setForm({ config: c, original: c.truckId })}>
                        Edit
                      </button>
                      <button
                        className={s.button}
                        onClick={() => confirm(`Remove ${c.truckId}? Its live twin, history and passport are discarded.`) && removeTruck(c.truckId)}
                      >
                        Remove
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          </div>
        )}
        <div className={`${s.row} ${s.actions}`}>
          <button className={s.primary} onClick={() => setForm({ config: newTruck(), original: null })}>
            Add a truck
          </button>
        </div>
      </Card>
      <ColdStores />
      {addingProduct && <ProductForm onDone={() => setAddingProduct(false)} />}
      <Card title="Product catalogue">
        <p className={s.muted}>
          Values without a cited source are estimates. Check them before relying on them, and note your source in
          "Your reference".
        </p>
        <div className={s.scroll}>
        <table className={s.table}>
          <thead>
            <tr>
              <th>Product</th>
              <th>Setpoint</th>
              <th>Safe range</th>
              <th>Shelf life at setpoint</th>
              <th>Q10</th>
              <th>Respiration</th>
              <th>Source</th>
              <th>Confidence</th>
              <th>Your reference</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {catalogue.map((p) => {
              const custom = customProducts.some((c) => c.id === p.id)
              const users = usedBy(p.id)
              return (
                <tr key={p.id}>
                  <td>
                    <b>{p.name}</b>
                  </td>
                  <td>{p.setpointC} °C</td>
                  <td>
                    {p.minC} to {p.maxC} °C
                  </td>
                  <td>{p.shelfLifeRefDays} days</td>
                  <td>{p.q10}</td>
                  <td>{p.respirationWPerKg} W/kg</td>
                  <Provenance id={`product:${p.id}`} label={p.name} source={p.source ?? 'Entered in this dashboard – verify'} confidence={p.confidence ?? 'low'} />
                  <td>
                    {custom ? (
                      <button
                        className={s.button}
                        disabled={users.length > 0}
                        title={users.length ? `Carried by ${users.join(', ')}` : undefined}
                        onClick={() => removeProduct(p.id)}
                      >
                        Delete
                      </button>
                    ) : (
                      <span className={s.muted}>Built-in</span>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
        </div>
        <div className={`${s.row} ${s.actions}`}>
          <button className={s.primary} onClick={() => setAddingProduct(true)}>
            Add a product
          </button>
        </div>
      </Card>
      <Webhook />
      <TruckParameters />
    </>
  )
}
