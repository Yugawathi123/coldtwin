// docs/DATA_SCHEMA.md: the simulator and the real ESP32 send the same shapes.
export interface SensorMessage {
  v: 1
  truckId: string
  /** Unix seconds (sim time for synthetic) */
  ts: number
  tAirC: number | null
  /** may be absent if there is no core probe */
  tCoreC?: number | null
  tAmbC: number | null
  rhPct: number | null
  door: 0 | 1
  compressorOn: 0 | 1
  currentRmsA: number
  /** 1024 samples at 1 kHz, sent once per minute */
  currentBurst: number[] | null
  lat: number | null
  lon: number | null
  speedKmh: number | null
  setpointC: number
  source: 'synthetic' | 'esp32'
}

export interface CommandMessage {
  v: 1
  type: 'setpoint'
  valueC: number
  reason: string
}

export type ProbeName = 'airProbe' | 'coreProbe'
export type SensorFaultMode = 'stuck' | 'drift' | 'bias' | 'dropout' | 'spike'

export interface FaultSpec {
  type: 'door' | 'wear' | 'power' | 'insulation' | 'heatwave' | 'stop' | 'sensor'
  atMin: number
  durationMin?: number
  value?: number
  rampToValue?: number
  rampMin?: number
  probe?: ProbeName
  mode?: SensorFaultMode
  rateCPerH?: number
}

export type ValueConfidence = 'low' | 'medium' | 'high'

export interface Product {
  id: string
  name: string
  setpointC: number
  minC: number
  maxC: number
  tRefC: number
  q10: number
  shelfLifeRefDays: number
  respirationWPerKg: number
  chillLimitC?: number
  chillPenaltyPerC?: number
  freezeLimitC?: number
  freezeToleranceMin?: number
  /** where the values came from; absent on products entered in the dashboard */
  source?: string
  confidence?: ValueConfidence
}

export interface ColdStore {
  name: string
  lat: number
  lon: number
  /** fixed detour time; worked out from the truck's position when absent */
  extraMin?: number
  /** made-up store for simulated trucks */
  demo?: boolean
}

export interface Route {
  points: number[][]
  durationMin: number
  stops: { atMin: number; durationMin: number }[]
}

export interface Scenario {
  id: string
  name: string
  route: string
  cargo: { product: string; massKg: number }[]
  ambient: number[][]
  faults: FaultSpec[]
  coreProbe: boolean
  setpointOverrideC?: number
}
