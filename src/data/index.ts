import productsJson from '../../data/products.json'
import scenariosJson from '../../data/scenarios.json'
import paramsJson from '../../data/truck_params.json'
import type { ColdStore, FaultSpec, Product, Route, Scenario, ValueConfidence } from '../types'

export const params = paramsJson
export type Params = typeof paramsJson
export const injections = paramsJson.injections as { label: string; fault: FaultSpec }[]
export const products = productsJson.products as Product[]
export const scenarios = scenariosJson.scenarios as unknown as Scenario[]
export const routes = scenariosJson.routes as Record<string, Route>
/** made up: only for simulated trucks */
export const demoColdStores: ColdStore[] = scenariosJson.coldStoresMock.map((s) => ({ ...s, demo: true }))

export function productById(id: string): Product {
  const p = products.find((x) => x.id === id)
  if (!p) throw new Error(`unknown product ${id}`)
  return p
}

export function scenarioById(id: string): Scenario {
  const s = scenarios.find((x) => x.id === id)
  if (!s) throw new Error(`unknown scenario ${id}`)
  return s
}

export const setpointOf = (s: Scenario): number =>
  s.setpointOverrideC ?? productById(s.cargo[0]!.product).setpointC

export interface ParameterInfo {
  /** place in truck_params.json, e.g. refrigeration.qCoolNomW */
  path: string
  label: string
  unit: string
  source: string
  confidence: ValueConfidence
}
export const parameterInfo = paramsJson.parameterInfo as ParameterInfo[]
export const parameterValue = (path: string): unknown =>
  path.split('.').reduce<unknown>((o, key) => (o as Record<string, unknown> | undefined)?.[key], paramsJson)
