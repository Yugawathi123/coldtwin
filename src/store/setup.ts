// Trip setup entered in the dashboard: which truck, where its data comes from, and what it carries.
import { scenarioById, scenarios, setpointOf } from '../data'
import type { ColdStore, Product, Scenario } from '../types'

export interface TruckConfig {
  truckId: string
  source: 'synthetic' | 'mqtt'
  /** simulator only: route, weather and faults */
  scenarioId: string
  /** live only: MQTT over WebSocket */
  brokerUrl: string
  cargo: { product: string; massKg: number }[]
  setpointC: number
  /** simulator only; a live truck reports a core probe by sending tCoreC */
  coreProbe: boolean
}

export const scenarioDefaults = (scenarioId: string) => {
  const s = scenarioById(scenarioId)
  return { scenarioId, cargo: s.cargo.map((c) => ({ ...c })), setpointC: setpointOf(s), coreProbe: s.coreProbe }
}

export const newTruck = (): TruckConfig => ({ truckId: '', source: 'synthetic', brokerUrl: '', ...scenarioDefaults(scenarios[0]!.id) })

/** the simulated trip: the chosen scenario's route, weather and faults with the entered truck and cargo */
export const tripScenario = (c: TruckConfig): Scenario => ({
  ...scenarioById(c.scenarioId),
  cargo: c.cargo,
  setpointOverrideC: c.setpointC,
  coreProbe: c.coreProbe,
})

export function findProduct(catalogue: Product[], id: string): Product {
  const p = catalogue.find((x) => x.id === id)
  if (!p) throw new Error(`unknown product ${id}`)
  return p
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** empty list = valid. otherIds are the IDs of the other trucks. */
export function validateTruck(c: TruckConfig, otherIds: string[], catalogue: Product[]): string[] {
  const errors: string[] = []
  // the ID becomes an MQTT topic level, so no / + #
  if (!/^[A-Za-z0-9_-]{1,32}$/.test(c.truckId)) errors.push('Truck ID: 1–32 letters, digits, - or _.')
  else if (otherIds.includes(c.truckId)) errors.push(`Truck ID ${c.truckId} is already in use.`)
  if (c.source === 'synthetic' && !scenarios.some((s) => s.id === c.scenarioId)) errors.push('Choose a simulated trip.')
  if (c.source === 'mqtt' && !/^wss?:\/\/[^\s/]+/.test(c.brokerUrl)) errors.push('Broker URL must start with ws:// or wss://.')
  if (!finite(c.setpointC) || c.setpointC < -30 || c.setpointC > 30) errors.push('Setpoint must be a number from −30 to 30 °C.')
  if (c.cargo.length === 0) errors.push('Add at least one consignment.')
  c.cargo.forEach((l, i) => {
    if (!catalogue.some((p) => p.id === l.product)) errors.push(`Consignment ${i + 1}: product not in the catalogue.`)
    if (!finite(l.massKg) || l.massKg <= 0 || l.massKg > 30000) errors.push(`Consignment ${i + 1}: mass must be 1–30000 kg.`)
  })
  return errors
}

export function validateColdStore(c: ColdStore, otherNames: string[]): string[] {
  const errors: string[] = []
  if (!c.name) errors.push('Name is required.')
  else if (otherNames.some((n) => n.toLowerCase() === c.name.toLowerCase())) errors.push(`${c.name} is already in the list.`)
  if (!finite(c.lat) || Math.abs(c.lat) > 90) errors.push('Latitude must be a number from −90 to 90.')
  if (!finite(c.lon) || Math.abs(c.lon) > 180) errors.push('Longitude must be a number from −180 to 180.')
  return errors
}

/** products the setpoint does not suit; allowed, because mixed loads are a real compromise */
export const setpointWarnings = (c: TruckConfig, catalogue: Product[]): string[] =>
  c.cargo
    .map((l) => catalogue.find((p) => p.id === l.product))
    .filter((p): p is Product => !!p && (c.setpointC < p.minC || c.setpointC > p.maxC))
    .map((p) => `${c.setpointC} °C is outside the safe range of ${p.name} (${p.minC} to ${p.maxC} °C).`)

export function validateProduct(p: Product, catalogue: Product[]): string[] {
  const errors: string[] = []
  if (!p.name) errors.push('Name is required.')
  else if (catalogue.some((x) => x.name.toLowerCase() === p.name.toLowerCase())) errors.push(`${p.name} is already in the catalogue.`)
  const required = { setpointC: 'Setpoint', minC: 'Lowest safe temperature', maxC: 'Highest safe temperature', q10: 'Q10', shelfLifeRefDays: 'Shelf life', respirationWPerKg: 'Respiration heat' } as const
  for (const [key, label] of Object.entries(required)) if (!finite(p[key as keyof typeof required])) errors.push(`${label} must be a number.`)
  const optional = { chillLimitC: 'Chilling limit', chillPenaltyPerC: 'Chill penalty', freezeLimitC: 'Freezing limit', freezeToleranceMin: 'Freeze tolerance' } as const
  for (const [key, label] of Object.entries(optional)) {
    const v = p[key as keyof typeof optional]
    if (v !== undefined && !finite(v)) errors.push(`${label} must be a number or left empty.`)
  }
  if (errors.length) return errors
  if (p.minC >= p.maxC) errors.push('Lowest safe temperature must be below the highest.')
  else if (p.setpointC < p.minC || p.setpointC > p.maxC) errors.push('Setpoint must be inside the safe range.')
  if (p.q10 <= 1 || p.q10 > 10) errors.push('Q10 must be above 1 and at most 10.')
  if (p.shelfLifeRefDays <= 0) errors.push('Shelf life must be above 0 days.')
  if (p.respirationWPerKg < 0) errors.push('Respiration heat cannot be negative.')
  if ((p.chillPenaltyPerC ?? 0) < 0 || (p.freezeToleranceMin ?? 0) < 0) errors.push('Penalties and tolerances cannot be negative.')
  return errors
}
