// The twin's own 2-node model. Uses calibrated UAwall and QcoolEff, never the simulator's.
import type { Params } from '../data'
import { capacityDerate, respirationW, solarW } from '../physics'
import type { Product } from '../types'

export type Cargo = (Product & { massKg: number })[]

export interface TwinModel {
  uaWall: number
  qCoolW: number
  cargo: Cargo
  p: Params
}

export interface Inputs {
  ts: number
  tAmbC: number
  door: 0 | 1
  compressorOn: 0 | 1
}

export const cargoCapacity = (m: TwinModel) => m.cargo.reduce((s, c) => s + c.massKg, 0) * m.p.cargo.cpJPerKgK

export function derivative(tAir: number, tCore: number, u: Inputs, m: TwinModel): [number, number] {
  const { p } = m
  const qCool = u.compressorOn ? m.qCoolW * capacityDerate(u.tAmbC, p) : 0
  return [
    ((m.uaWall + p.uaDoorWPerK * u.door) * (u.tAmbC - tAir) + p.hAWPerK * (tCore - tAir) - qCool + solarW(u.ts, p)) /
      p.airNode.CaJPerK,
    (p.hAWPerK * (tAir - tCore) + respirationW(m.cargo, tCore)) / cargoCapacity(m),
  ]
}
