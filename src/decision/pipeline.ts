// ARCHITECTURE.md data flow: one SensorMessage in, updated twin state out. No sim imports, no React.
import { params as p } from '../data'
import { interpolate } from '../physics'
import type { ColdStore, SensorMessage } from '../types'
import { calibrate, indices, initCalibration } from '../twin/calibration'
import { analyzeBurst, dutyCycle, type Spectrum } from '../twin/compressorHealth'
import { initEstimate, innovation, predict, sigmaCore, update, type Estimate } from '../twin/estimator'
import { excursion, forecast, type ForecastPoint } from '../twin/forecast'
import type { Cargo, Inputs, TwinModel } from '../twin/model'
import { initProbeHealth, switchResidualZ, updateProbe } from '../twin/sensorHealth'
import { initShelf, shelfReport, updateShelf } from '../twin/shelfLife'
import { evaluateAlerts, type Alert } from './alerts'
import type { PassportRecord } from './passport'
import { isWarm, rootCause, type Cause } from './rootCause'
import { nearestStore, rankOptions, type Detour, type Option } from './whatIf'

export interface TripManifest {
  cargo: Cargo
  stops: { atMin: number; durationMin: number }[]
  /** mocked weather forecast, [[minute, °C]] */
  ambient: number[][]
  /** stores a truck may divert to; may change during the trip */
  coldStores: ColdStore[]
}

export interface PipelineOptions {
  start?: { uaFactor: number; qCoolFactor: number }
  /** false keeps the starting insulation and cooling values, to measure what self-calibration is worth */
  selfCalibrate?: boolean
  /** skip causes, forecasts and what-if: the estimate itself does not use them */
  estimateOnly?: boolean
}

export interface HistoryPoint {
  tMin: number
  airC: number | null
  coreC: number
  sigmaC: number
  airEstC: number
  ambC: number
  setpointC: number
  insulationIndex: number
  duty: number
  health: number | null
  resAirC: number | null
  resCoreC: number | null
}

export class TwinPipeline {
  private estimate: Estimate | null = null
  private cal
  private air = initProbeHealth()
  private core = initProbeHealth()
  private hasCore = false
  private shelf
  private startTs = 0
  private tripId = ''
  private lastTs = 0
  private lastOn: 0 | 1 = 0
  private lastSetpoint: number | null = null
  private lastDoorTs = -Infinity
  private lastAmbC: number | null = null
  private dutyRing: (0 | 1)[] = []
  private offS = 0
  private spectrum: Spectrum | null = null
  private healthScore: number | null = null
  private airMinuteAgo = 0
  private nextSlowTs = 0
  private nextPassportTs = 0
  private history: HistoryPoint[] = []
  private causes: Cause[] = []
  private alerts: Alert[] = []
  private forecastPoints: ForecastPoint[] = []
  private options: Option[] = []
  private coldStore: Detour | null = null
  private excursion: { probability: number; etaMin: number | null } = { probability: 0, etaMin: null }
  private records: PassportRecord[] = []
  private latest: SensorMessage | null = null
  private track: [number, number][] = []

  constructor(private trip: TripManifest, private settings: PipelineOptions = {}) {
    this.cal = initCalibration(p, settings.start)
    this.shelf = trip.cargo.map(initShelf)
  }

  private model(): TwinModel {
    return { uaWall: this.cal.uaWall, qCoolW: this.cal.qCoolW, cargo: this.trip.cargo, p }
  }

  update(msg: SensorMessage): void {
    if (this.estimate && msg.ts <= this.lastTs) return // duplicate or out of order
    const first = !this.estimate
    if (first) {
      this.startTs = this.lastTs = this.nextSlowTs = this.nextPassportTs = msg.ts
      this.tripId = `${msg.truckId}_${new Date(msg.ts * 1000).toISOString().slice(0, 16).replace(/[-:]/g, '')}Z`
      this.estimate = initEstimate(msg.tAirC ?? msg.setpointC, msg.tCoreC ?? msg.tAirC ?? msg.setpointC, p.estimator.initSigmaC)
      this.airMinuteAgo = this.estimate.tAir
      this.lastOn = msg.compressorOn
    }
    const dt = first ? p.tickSeconds : msg.ts - this.lastTs
    this.lastAmbC = msg.tAmbC ?? this.lastAmbC
    const u: Inputs = { ts: msg.ts, tAmbC: this.lastAmbC ?? msg.setpointC, door: msg.door, compressorOn: msg.compressorOn }
    this.hasCore ||= msg.tCoreC !== undefined

    const prev = this.estimate!
    let e = prev
    const model = this.model()
    for (let left = dt; left > 0; left -= p.pipeline.maxStepS) e = predict(e, u, model, Math.min(left, p.pipeline.maxStepS))
    const predicted = e

    const rAir = p.sensors.airProbe.rC2
    const rCore = p.sensors.coreProbe.rC2
    const zAir = msg.tAirC === null ? null : innovation(e, 'air', msg.tAirC, rAir)
    const zCore = msg.tCoreC == null ? null : innovation(e, 'core', msg.tCoreC, rCore)

    if (msg.door) this.lastDoorTs = msg.ts
    const quiet = msg.ts - this.lastDoorTs > 60 && this.lastSetpoint === msg.setpointC
    this.air = updateProbe(
      this.air,
      {
        ts: msg.ts,
        value: msg.tAirC,
        z: zAir?.z ?? 0,
        driftZ: quiet && msg.tAirC !== null ? switchResidualZ(this.lastOn, msg.compressorOn, msg.tAirC, msg.setpointC, p) : null,
        predictedStepC: Math.abs(predicted.tAir - prev.tAir),
      },
      p,
    )
    if (this.hasCore)
      this.core = updateProbe(
        this.core,
        {
          ts: msg.ts,
          value: msg.tCoreC ?? null,
          z: zCore?.z ?? 0,
          driftZ: this.air.status === 'ok' ? (zCore?.z ?? null) : null,
          predictedStepC: Math.abs(predicted.tCore - prev.tCore),
        },
        p,
      )

    // a suspect or faulty probe is down-weighted before the update
    const factor = (status: string) => (status === 'ok' ? 1 : p.sensorHealth.faultyRFactor)
    if (msg.tAirC !== null) e = update(e, 'air', msg.tAirC, rAir * factor(this.air.status))
    if (msg.tCoreC != null) e = update(e, 'core', msg.tCoreC, rCore * factor(this.core.status))
    this.estimate = e

    if (this.settings.selfCalibrate !== false)
      this.cal = calibrate(this.cal, u, this.air.status === 'ok' ? msg.tAirC : null, e.tCore, dt, p)
    this.dutyRing.push(msg.compressorOn)
    if (this.dutyRing.length > p.compressor.dutyWindowS / p.tickSeconds) this.dutyRing.shift()
    this.offS = msg.currentRmsA < p.refrigeration.currentOnThresholdA ? this.offS + dt : 0

    const spectrum = msg.currentBurst && analyzeBurst(msg.currentBurst, p)
    if (spectrum) {
      const prevScore = this.healthScore ?? spectrum.healthScore
      this.spectrum = spectrum
      this.healthScore = prevScore + p.pipeline.healthSmoothing * (spectrum.healthScore - prevScore)
    }
    this.shelf = this.shelf.map((s, i) => updateShelf(s, this.trip.cargo[i]!, e.tCore, sigmaCore(e, p), dt, p.forecast.kAverageS))

    this.lastTs = msg.ts
    this.lastOn = msg.compressorOn
    this.lastSetpoint = msg.setpointC
    this.latest = msg
    if (msg.ts >= this.nextSlowTs && !this.settings.estimateOnly) {
      this.nextSlowTs = msg.ts + p.pipeline.slowEveryS
      this.slowUpdate(msg, u, zAir?.residual ?? null, zCore?.residual ?? null)
    }
    if (msg.ts >= this.nextPassportTs) {
      this.nextPassportTs = msg.ts + p.passportIntervalMin * 60
      this.addRecord()
    }
  }

  private sensorFault() {
    for (const [probe, h] of [['airProbe', this.air], ['coreProbe', this.core]] as const)
      if (h.status === 'faulty') return { probe, type: h.type!, confidence: h.confidence }
    return null
  }

  private slowUpdate(msg: SensorMessage, u: Inputs, resAirC: number | null, resCoreC: number | null) {
    const e = this.estimate!
    const tripMin = (msg.ts - this.startTs) / 60
    const idx = indices(this.cal, p)
    const duty = dutyCycle(this.dutyRing)
    const offMin = this.offS / 60
    const unitAvailable = !(offMin > p.rootCause.powerOffMin && isWarm(e.tAir, msg.setpointC, p))
    const sensorFault = this.sensorFault()
    const offset = u.tAmbC - interpolate(this.trip.ambient, tripMin)
    const ambientAt = (t: number) => interpolate(this.trip.ambient, tripMin + t) + offset
    const minC = Math.max(...this.trip.cargo.map((c) => c.minC))
    const maxC = Math.min(...this.trip.cargo.map((c) => c.maxC))

    this.forecastPoints = forecast(e, this.model(), msg.ts, msg.compressorOn, (t) => ({
      tAmbC: ambientAt(t),
      door:
        (msg.door && t < p.whatIf.assumedDoorOpenMin) ||
        this.trip.stops.some((s) => tripMin + t >= s.atMin && tripMin + t < s.atMin + p.whatIf.plannedDoorOpenMin)
          ? 1
          : 0,
      unitAvailable,
      setpointC: msg.setpointC,
    }))
    this.excursion = excursion(this.forecastPoints, minC, maxC)

    this.causes = rootCause(
      {
        door: msg.door,
        airRiseCPerMin: e.tAir - this.airMinuteAgo,
        tAirC: e.tAir,
        tAmbC: u.tAmbC,
        setpointC: msg.setpointC,
        compressorOn: msg.compressorOn,
        currentOffMin: offMin,
        healthScore: this.healthScore,
        coolingEfficiency: idx.coolingEfficiency,
        insulationIndex: idx.insulationIndex,
        duty,
        tripMin,
        coreMinusAirC: e.tCore - e.tAir,
        sensorFault,
      },
      p,
    )
    this.airMinuteAgo = e.tAir
    this.alerts = evaluateAlerts(this.alerts, { ts: msg.ts, causes: this.causes, excursion: this.excursion, sensorFault }, p)

    this.coldStore = nearestStore(this.trip.coldStores, msg.lat, msg.lon, p)
    this.options = rankOptions(
      {
        ts: msg.ts,
        estimate: e,
        model: this.model(),
        compressorOn: msg.compressorOn,
        door: msg.door,
        unitAvailable,
        setpointC: msg.setpointC,
        tripMin,
        ambientAt,
        stops: this.trip.stops,
        shelf: this.shelf,
        coldStore: this.coldStore,
      },
      p,
    )
    if (msg.lat !== null && msg.lon !== null)
      this.track = [...this.track, [msg.lat, msg.lon] as [number, number]].slice(-p.pipeline.historyMax)

    this.history = [
      ...this.history,
      {
        tMin: tripMin,
        airC: msg.tAirC,
        coreC: e.tCore,
        sigmaC: sigmaCore(e, p),
        airEstC: e.tAir,
        ambC: u.tAmbC,
        setpointC: msg.setpointC,
        insulationIndex: idx.insulationIndex,
        duty,
        health: this.healthScore,
        resAirC,
        resCoreC,
      },
    ].slice(-p.pipeline.historyMax)
  }

  private addRecord() {
    const e = this.estimate!
    this.records = [
      ...this.records,
      [
        Math.round((this.lastTs - this.startTs) / 60),
        +e.tCore.toFixed(2),
        +sigmaCore(e, p).toFixed(2),
        +Math.min(...this.shelfReports().map((r) => r.rslDays)).toFixed(2),
        this.alerts.map((a) => a.id).join(','),
        this.latest!.source,
      ],
    ]
  }

  /** trip end: seal the passport with a final record */
  finish(): void {
    if (this.estimate && this.records.at(-1)?.[0] !== Math.round((this.lastTs - this.startTs) / 60)) this.addRecord()
  }

  private shelfReports() {
    const e = this.estimate!
    return this.trip.cargo.map((c, i) => ({ product: c, ...shelfReport(this.shelf[i]!, c, e.tCore, sigmaCore(e, p)) }))
  }

  /** null until the first message */
  snapshot() {
    if (!this.estimate || !this.latest) return null
    return {
      msg: this.latest,
      /** truck and start time, e.g. TN-01-RF-0001_20261218T0030Z */
      tripId: this.tripId,
      tripMin: (this.lastTs - this.startTs) / 60,
      estimate: this.estimate,
      coreSigmaC: sigmaCore(this.estimate, p),
      calibration: { ...indices(this.cal, p), uaWallWPerK: this.cal.uaWall, qCoolW: this.cal.qCoolW },
      air: this.air,
      core: this.hasCore ? this.core : null,
      spectrum: this.spectrum,
      healthScore: this.healthScore,
      duty: dutyCycle(this.dutyRing),
      shelf: this.shelfReports(),
      history: this.history,
      forecast: this.forecastPoints,
      causes: this.causes,
      alerts: this.alerts,
      options: this.options,
      coldStore: this.coldStore,
      excursion: this.excursion,
      records: this.records,
      track: this.track,
    }
  }
}

export type Snapshot = NonNullable<ReturnType<TwinPipeline['snapshot']>>
