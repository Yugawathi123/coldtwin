import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { demoColdStores, params, products as builtInProducts, routes } from '../data'
import { buildChain, type PassportEntry } from '../decision/passport'
import { TwinPipeline, type Snapshot } from '../decision/pipeline'
import type { Truth } from '../sim/model'
import { MqttSource } from '../sources/MqttSource'
import { SyntheticSource } from '../sources/SyntheticSource'
import type { ColdStore, FaultSpec, Product, SensorMessage, ValueConfidence } from '../types'
import { findProduct, scenarioDefaults, tripScenario, validateColdStore, validateTruck, type TruckConfig } from './setup'
import { dueAlerts, postWebhook, validateWebhook, type WebhookBody } from './webhook'
import { addSample, emptyValidation, type Validation } from './validation'

export type Screen = 'tower' | 'twin' | 'shelf' | 'whatif' | 'sensors' | 'passport' | 'validation' | 'setup'

export interface Truck {
  truckId: string
  config: TruckConfig
  snap: Snapshot | null
  validation: Validation
  faults: { tMin: number; label: string }[]
  chain: PassportEntry[]
  done: boolean
  /** state of the data link, shown in the dashboard */
  link: string
}

/** what the user found when checking a preset value */
export interface Reference {
  reference: string
  confidence: ValueConfidence
}

interface State {
  configs: TruckConfig[]
  customProducts: Product[]
  /** entered by the user; demo stores are kept apart */
  coldStores: ColdStore[]
  /** by `product:<id>` or `param:<path>` */
  references: Record<string, Reference>
  /** empty = alerts stay in the dashboard */
  webhookUrl: string
  webhookStatus: string
  trucks: Record<string, Truck>
  selected: string
  speed: number
  paused: boolean
  screen: Screen
  select(truckId: string): void
  setScreen(screen: Screen): void
  startFleet(speed?: number): void
  /** add a truck, or replace the one called `replacing`, and (re)start its trip */
  saveTruck(config: TruckConfig, replacing: string | null): void
  removeTruck(truckId: string): void
  addProduct(product: Product): void
  removeProduct(id: string): void
  /** add a cold store, or replace the one called `replacing` */
  saveColdStore(store: ColdStore, replacing: string | null): void
  removeColdStore(name: string): void
  setReference(key: string, reference: Reference): void
  setWebhook(url: string): void
  testWebhook(): void
  loadScenario(truckId: string, scenarioId: string): void
  setSpeed(speed: number): void
  togglePause(): void
  inject(label: string, fault: FaultSpec): void
  applySetpoint(valueC: number, reason: string): void
}

const sources = new Map<string, SyntheticSource | MqttSource>()

export const catalogueOf = (custom: Product[]) => [...builtInProducts, ...custom]

const demoFleet = (): TruckConfig[] =>
  params.fleet.map((t) => ({ truckId: t.truckId, source: 'synthetic', brokerUrl: '', ...scenarioDefaults(t.scenario) }))

export const useStore = create<State>()(
  persist(
    (set, get) => {
      const patch = (truckId: string, change: Partial<Truck>) =>
        set((s) => (s.trucks[truckId] ? { trucks: { ...s.trucks, [truckId]: { ...s.trucks[truckId]!, ...change } } } : {}))
      const blank = (config: TruckConfig, link: string): Truck => ({
        truckId: config.truckId,
        config,
        snap: null,
        validation: emptyValidation(),
        faults: [],
        chain: [],
        done: false,
        link,
      })

      function send(body: WebhookBody) {
        const url = get().webhookUrl
        if (!url || validateWebhook(url).length) return
        void postWebhook(url, body).then((webhookStatus) => set({ webhookStatus }))
      }

      function stop(truckId: string) {
        sources.get(truckId)?.stop()
        sources.delete(truckId)
      }

      function launch(config: TruckConfig) {
        const id = config.truckId
        stop(id)
        const catalogue = catalogueOf(get().customProducts)
        // saved setups come back from the browser's storage: check them again before use
        const errors = validateTruck(config, [], catalogue)
        if (errors.length) {
          set((s) => ({ trucks: { ...s.trucks, [id]: blank(config, `Not started: ${errors[0]}`) } }))
          return
        }
        const synthetic = config.source === 'synthetic'
        const scenario = synthetic ? tripScenario(config) : null
        const pipeline = new TwinPipeline({
          cargo: config.cargo.map((c) => ({ ...findProduct(catalogue, c.product), massKg: c.massKg })),
          stops: scenario ? routes[scenario.route]!.stops : [],
          // shortcut: live trucks have no weather or stop plan yet, so forecasts hold the measured ambient; add a weather feed later
          ambient: scenario?.ambient ?? [[0, 0]],
          // read on every use, so a store entered mid-trip is offered at once; a live truck never gets a demo store
          get coldStores() {
            const own = get().coldStores.filter((c) => validateColdStore(c, []).length === 0)
            return synthetic ? [...demoColdStores, ...own] : own
          },
        })
        const validation = emptyValidation()
        let truth: Truth | null = null
        let sampled = 0
        const lastSent = new Map<string, number>()
        let hashed = 0

        const receive = (msg: SensorMessage) => {
          pipeline.update(msg)
          const snap = pipeline.snapshot()
          if (snap)
            for (const { sinceTs: _, ...alert } of dueAlerts(snap.alerts, lastSent, msg.ts, params.webhookRepeatMin * 60))
              send({ type: 'coldtwin.alert', truckId: id, source: msg.source, ts: msg.ts, alert })
          if (!truth || !snap) return
          const keep = snap.tripMin >= sampled
          if (keep) sampled = Math.floor(snap.tripMin) + 1
          addSample(validation, snap.tripMin, truth.tCoreC, snap.estimate.tCore, snap.coreSigmaC, keep)
        }
        const publish = (done: boolean) => {
          if (sources.get(id) !== source) return // a newer trip replaced this one
          if (done) pipeline.finish()
          const snap = pipeline.snapshot()
          if (!snap) return
          patch(id, { snap, validation: { ...validation }, done })
          if (snap.records.length === hashed) return
          hashed = snap.records.length
          void buildChain(snap.records).then((chain) => {
            if (sources.get(id) === source) patch(id, { chain })
          })
        }

        let source: SyntheticSource | MqttSource
        if (scenario) {
          const sim = new SyntheticSource(scenario, catalogue, id, get().speed)
          sim.onTruth((t) => (truth = t))
          sim.onBatchEnd(publish)
          source = sim
        } else {
          const live = new MqttSource(config.brokerUrl, id)
          live.onStatus((link) => patch(id, { link }))
          source = live
        }
        source.onMessage((msg) => {
          receive(msg)
          if (source instanceof MqttSource) publish(false)
        })
        sources.set(id, source)
        set((s) => ({ trucks: { ...s.trucks, [id]: blank(config, synthetic ? 'Simulator' : 'Connecting…') } }))
        source.start()
        if (source instanceof SyntheticSource && get().paused) source.setPaused(true)
      }

      const forSim = (fn: (s: SyntheticSource) => void) => sources.forEach((s) => s instanceof SyntheticSource && fn(s))

      return {
        configs: demoFleet(),
        customProducts: [],
        coldStores: [],
        references: {},
        webhookUrl: '',
        webhookStatus: '',
        trucks: {},
        selected: params.fleet[0]!.truckId,
        speed: params.ui.defaultSpeed,
        paused: false,
        screen: 'tower',
        select: (selected) => set({ selected }),
        setScreen: (screen) => set({ screen }),
        startFleet(speed) {
          if (sources.size) return
          if (speed) set({ speed })
          const { configs, selected } = get()
          if (!configs.some((c) => c.truckId === selected)) set({ selected: configs[0]?.truckId ?? '' })
          configs.forEach(launch)
        },
        saveTruck(config, replacing) {
          if (replacing && replacing !== config.truckId) get().removeTruck(replacing)
          const configs = get().configs
          const at = configs.findIndex((c) => c.truckId === config.truckId)
          set({ configs: at < 0 ? [...configs, config] : configs.map((c, i) => (i === at ? config : c)), selected: config.truckId })
          launch(config)
        },
        removeTruck(truckId) {
          stop(truckId)
          const configs = get().configs.filter((c) => c.truckId !== truckId)
          const trucks = { ...get().trucks }
          delete trucks[truckId]
          set({ configs, trucks, selected: get().selected === truckId ? (configs[0]?.truckId ?? '') : get().selected })
        },
        addProduct: (product) => set({ customProducts: [...get().customProducts, product] }),
        removeProduct(id) {
          // a product still on a truck stays: the Setup screen disables its delete button
          if (get().configs.some((c) => c.cargo.some((l) => l.product === id))) return
          set({ customProducts: get().customProducts.filter((p) => p.id !== id) })
        },
        saveColdStore: (store, replacing) =>
          set({ coldStores: [...get().coldStores.filter((c) => c.name !== replacing), store].sort((a, b) => a.name.localeCompare(b.name)) }),
        removeColdStore: (name) => set({ coldStores: get().coldStores.filter((c) => c.name !== name) }),
        setReference: (key, reference) => set({ references: { ...get().references, [key]: reference } }),
        setWebhook: (webhookUrl) => set({ webhookUrl, webhookStatus: '' }),
        testWebhook: () =>
          send({
            type: 'coldtwin.test',
            truckId: get().selected,
            source: 'synthetic',
            ts: Math.floor(Date.now() / 1000),
            alert: { id: 'test', title: 'Test alert', cause: 'None: this is a test', confidence: 1, action: 'No action needed', etaMin: null },
          }),
        loadScenario(truckId, scenarioId) {
          const config = get().configs.find((c) => c.truckId === truckId)
          if (config) get().saveTruck({ ...config, ...scenarioDefaults(scenarioId) }, truckId)
        },
        setSpeed(speed) {
          set({ speed })
          forSim((s) => s.setSpeed(speed))
        },
        togglePause() {
          const paused = !get().paused
          set({ paused })
          forSim((s) => s.setPaused(paused))
        },
        inject(label, fault) {
          const truck = get().trucks[get().selected]
          const source = sources.get(get().selected)
          if (!truck || !(source instanceof SyntheticSource)) return
          source.inject(fault)
          patch(truck.truckId, { faults: [...truck.faults, { tMin: truck.snap?.tripMin ?? 0, label }] })
        },
        applySetpoint(valueC, reason) {
          sources.get(get().selected)?.sendCommand({ v: 1, type: 'setpoint', valueC, reason })
        },
      }
    },
    {
      name: 'coldtwin-setup',
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: (s) => ({ configs: s.configs, customProducts: s.customProducts, coldStores: s.coldStores, references: s.references, webhookUrl: s.webhookUrl, selected: s.selected, speed: s.speed }),
    },
  ),
)

export const useCatalogue = () => catalogueOf(useStore((st) => st.customProducts))
