import { params as p, products, routes } from '../data'
import { capacityDerate, interpolate, respirationW, solarW } from '../physics'
import type { FaultSpec, ProbeName, Product, Scenario, SensorMessage } from '../types'

/** Hidden truth, for the validation panel only. */
export interface Truth {
  tAirC: number
  tCoreC: number
  tCoreDoorEndC: number
  wear: number
  uaWall: number
}

export interface Tick {
  msg: SensorMessage
  truth: Truth
}

/** imperfections of a real installation, for the stress test */
export interface Mismatch {
  noiseSigmaC: number
  airBiasC: number
  coreBiasC: number
  ambientBiasC: number
  /** every probe reading arrives this many messages late */
  delaySamples: number
  /** cargo loaded this much warmer (or colder) than the setpoint */
  loadOffsetC: number
  /** the twin's starting insulation and cooling values, as a multiple of the true nominal ones */
  start: { uaFactor: number; qCoolFactor: number }
}

export function drawMismatch(seed: number): Mismatch {
  const rand = mulberry32(seed)
  const gauss = () => Math.sqrt(-2 * Math.log(rand() || 1e-12)) * Math.cos(2 * Math.PI * rand())
  const s = p.stress
  const factor = () => 1 + (rand() < 0.5 ? -1 : 1) * (s.startErrorMin + rand() * (s.startErrorMax - s.startErrorMin))
  return {
    noiseSigmaC: s.noiseSigmaC,
    airBiasC: gauss() * s.biasSigmaC,
    coreBiasC: gauss() * s.biasSigmaC,
    ambientBiasC: gauss() * s.biasSigmaC,
    delaySamples: 1 + Math.floor(rand() * s.delaySamplesMax),
    loadOffsetC: gauss() * s.loadSigmaC,
    start: { uaFactor: factor(), qCoolFactor: factor() },
  }
}

function mulberry32(seed: number) {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** catalogue: products the cargo may name, including ones entered in the dashboard */
export function createSim(scenario: Scenario, truckId: string, seed = p.sim.seed, catalogue: Product[] = products, mismatch?: Mismatch) {
  const rand = mulberry32(seed)
  const gauss = () => Math.sqrt(-2 * Math.log(rand() || 1e-12)) * Math.cos(2 * Math.PI * rand())
  const route = routes[scenario.route]!
  const cargo = scenario.cargo.map((c) => {
    const product = catalogue.find((x) => x.id === c.product)
    if (!product) throw new Error(`unknown product ${c.product}`)
    return { ...product, massKg: c.massKg }
  })
  const cCargo = cargo.reduce((m, c) => m + c.massKg, 0) * p.cargo.cpJPerKgK
  const faults: FaultSpec[] = [...scenario.faults]
  const late: Record<string, (number | null)[]> = {}
  const biasC = { airProbe: mismatch?.airBiasC ?? 0, coreProbe: mismatch?.coreBiasC ?? 0, ambientProbe: mismatch?.ambientBiasC ?? 0 }
  const stuckAt = new Map<FaultSpec, number>()
  const stoppedMin = route.stops.reduce((s, x) => s + x.durationMin, 0)

  let setpointC = scenario.setpointOverrideC ?? cargo[0]!.setpointC
  let tAir = setpointC
  let tCore = setpointC + (mismatch?.loadOffsetC ?? 0)
  let tDoorEnd = tCore
  let timeS = 0
  let movingS = 0
  let compressorOn = false
  let justStarted = false

  const active = (f: FaultSpec) =>
    timeS >= f.atMin * 60 && (f.durationMin === undefined || timeS < (f.atMin + f.durationMin) * 60)
  const activeOfType = (type: FaultSpec['type']) => faults.filter((f) => f.type === type && active(f))
  const scheduledStop = () => route.stops.find((s) => timeS >= s.atMin * 60 && timeS < (s.atMin + s.durationMin) * 60)

  const wearNow = () =>
    Math.min(
      1,
      activeOfType('wear').reduce((w, f) => {
        if (f.rampToValue === undefined) return w + (f.value ?? 0)
        const frac = Math.min(1, (timeS - f.atMin * 60) / ((f.rampMin ?? 1) * 60))
        return w + f.rampToValue * frac
      }, 0),
    )
  const uaWallNow = () =>
    p.uaWall0WPerK * (1 + activeOfType('insulation').reduce((s, f) => s + (f.value ?? 0), 0))
  const ambientNow = () =>
    interpolate(scenario.ambient, timeS / 60) + activeOfType('heatwave').reduce((s, f) => s + (f.value ?? 0), 0)
  const doorNow = () => {
    const stop = scheduledStop()
    return activeOfType('door').length > 0 || (!!stop && timeS < (stop.atMin + p.sim.stopDoorOpenMin) * 60)
  }
  const stopped = () => !!scheduledStop() || activeOfType('stop').length > 0 || activeOfType('door').length > 0

  function substep(dt: number) {
    const powerCut = activeOfType('power').length > 0
    const band = p.refrigeration.thermostatBandC
    const wasOn = compressorOn
    if (powerCut) compressorOn = false
    else if (tAir > setpointC + band) compressorOn = true
    else if (tAir < setpointC - band) compressorOn = false
    if (compressorOn && !wasOn) justStarted = true

    const tAmb = ambientNow()
    const door = doorNow() ? 1 : 0
    const wear = wearNow()
    const qCool = compressorOn
      ? p.refrigeration.qCoolNomW * (1 - p.sim.qCoolWearLoss * wear) * capacityDerate(tAmb, p)
      : 0
    const hA = p.hAWPerK
    const dAir =
      (uaWallNow() * (tAmb - tAir) + p.uaDoorWPerK * door * (tAmb - tAir) + hA * (tCore - tAir) - qCool +
        solarW(p.sim.startEpochS + timeS, p)) / p.airNode.CaJPerK
    const dCore = (hA * (tAir - tCore) + respirationW(cargo, tCore)) / cCargo
    // the door-end pallet: a slice of the load that exchanges faster and sees the open door
    const dDoorEnd =
      (p.sim.doorEndHaFactor * hA * (tAir - tDoorEnd) +
        p.sim.doorEndUaDoorFraction * p.uaDoorWPerK * door * (tAmb - tDoorEnd) +
        respirationW(cargo, tDoorEnd)) / cCargo
    tAir += dAir * dt
    tCore += dCore * dt
    tDoorEnd += dDoorEnd * dt
    if (!stopped()) movingS += dt
    timeS += dt
  }

  function probe(name: ProbeName | 'ambientProbe', truth: number): number | null {
    const sensor = p.sensors[name]
    let value = truth + biasC[name] + gauss() * Math.max(sensor.noiseSigmaC, mismatch?.noiseSigmaC ?? 0)
    let dropped = false
    for (const f of faults) {
      if (f.type !== 'sensor' || f.probe !== name || !active(f)) continue
      if (f.mode === 'dropout') dropped = true
      else if (f.mode === 'bias') value += f.value ?? p.sim.defaultBiasC
      else if (f.mode === 'drift') value += ((f.rateCPerH ?? p.sim.defaultDriftCPerH) * (timeS - f.atMin * 60)) / 3600
      else if (f.mode === 'spike' && rand() < p.sim.spikeProbability) value += rand() < 0.5 ? p.sim.spikeC : -p.sim.spikeC
      else if (f.mode === 'stuck') {
        if (!stuckAt.has(f)) stuckAt.set(f, value)
        value = stuckAt.get(f)!
      }
    }
    const reading = dropped ? null : Math.round(value / sensor.resolutionC) * sensor.resolutionC
    if (!mismatch) return reading
    const queue = (late[name] ??= [])
    queue.push(reading)
    return queue.length > mismatch.delaySamples ? queue.shift()! : queue[0]!
  }

  function burst(irms: number, wear: number): number[] {
    const s = p.sim
    const h3 = s.h3Base * irms * (1 + s.h3Wear * wear)
    const h5 = s.h5Base * irms * (1 + s.h5Wear * wear)
    return Array.from({ length: s.burstSamples }, (_, n) => {
      const t = n / s.sampleHz
      const w = 2 * Math.PI * s.mainsHz * t
      const surge = justStarted && t < s.surgeS ? p.refrigeration.surgeFactor * p.refrigeration.iNomA * Math.SQRT2 * Math.sin(w) : 0
      return irms * Math.SQRT2 * Math.sin(w) + h3 * Math.sin(3 * w) + h5 * Math.sin(5 * w) + surge + gauss() * s.currentNoiseA
    })
  }

  function position(): [number, number] {
    const frac = Math.min(1, movingS / ((route.durationMin - stoppedMin) * 60))
    const at = frac * (route.points.length - 1)
    const i = Math.min(route.points.length - 2, Math.floor(at))
    const [a, b] = [route.points[i]!, route.points[i + 1]!]
    return [a[0]! + (b[0]! - a[0]!) * (at - i), a[1]! + (b[1]! - a[1]!) * (at - i)]
  }

  return {
    /** advance one message interval (tickSeconds) */
    step(): Tick {
      for (let s = 0; s < p.tickSeconds; s += p.sim.dtS) substep(p.sim.dtS)
      const wear = wearNow()
      const irms = compressorOn ? p.refrigeration.iNomA * (1 + p.sim.iRiseWear * wear) : 0
      const [lat, lon] = position()
      const isStopped = stopped()
      const sendBurst = compressorOn && timeS % p.sim.burstEveryS === 0
      const msg: SensorMessage = {
        v: 1,
        truckId,
        ts: p.sim.startEpochS + timeS,
        tAirC: probe('airProbe', tAir),
        ...(scenario.coreProbe ? { tCoreC: probe('coreProbe', tCore) } : {}),
        tAmbC: probe('ambientProbe', ambientNow()),
        rhPct: p.sim.rhPct,
        door: doorNow() ? 1 : 0,
        compressorOn: compressorOn ? 1 : 0,
        currentRmsA: Math.max(0, irms + gauss() * p.sim.currentNoiseA * 0.3),
        currentBurst: sendBurst ? burst(irms, wear) : null,
        lat,
        lon,
        speedKmh: isStopped ? 0 : 60,
        setpointC,
        source: 'synthetic',
      }
      if (sendBurst) justStarted = false
      return { msg, truth: { tAirC: tAir, tCoreC: tCore, tCoreDoorEndC: tDoorEnd, wear, uaWall: uaWallNow() } }
    },
    /** live fault injection: starts now */
    inject(fault: FaultSpec) {
      faults.push({ ...fault, atMin: timeS / 60 })
    },
    setSetpoint(valueC: number) {
      setpointC = valueC
    },
    get done() {
      return timeS >= route.durationMin * 60
    },
  }
}
