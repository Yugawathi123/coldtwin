import type { Params } from '../data'
import type { Cause } from './rootCause'

export interface Alert {
  id: string
  sinceTs: number
  title: string
  cause: string
  confidence: number
  action: string
  etaMin: number | null
}

export interface AlertInput {
  ts: number
  causes: Cause[]
  excursion: { probability: number; etaMin: number | null }
  sensorFault: { probe: string; type: string; confidence: number } | null
}

/** Alert only for a likely core excursion, or a detected sensor / compressor / power fault. */
export function evaluateAlerts(active: Alert[], input: AlertInput, p: Params): Alert[] {
  const next: Alert[] = []
  const raise = (id: string, title: string, cause: Cause, confidence: number, etaMin: number | null) => {
    const sinceTs = active.find((a) => a.id === id)?.sinceTs ?? input.ts
    next.push({ id, sinceTs, title, cause: cause.label, confidence, action: cause.action, etaMin })
  }
  if (input.excursion.probability >= p.thresholds.alertProbability)
    raise('excursion', 'Cargo core leaving its limits', input.causes[0]!, input.excursion.probability, input.excursion.etaMin)
  for (const cause of input.causes) {
    if (cause.id === 'sensor' && input.sensorFault)
      raise(`sensor:${input.sensorFault.probe}`, 'Sensor fault', cause, input.sensorFault.confidence, null)
    if ((cause.id === 'compressor' || cause.id === 'power') && cause.score >= p.rootCause.causeThreshold)
      raise(cause.id, cause.label, cause, cause.confidence, input.excursion.etaMin)
  }
  return next
}
