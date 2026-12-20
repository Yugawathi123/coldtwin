// Optional outgoing alerts: one JSON POST when an alert fires. The receiver can forward it to WhatsApp or SMS.
import type { Alert } from '../decision/alerts'
import type { SensorMessage } from '../types'

export interface WebhookBody {
  type: 'coldtwin.alert' | 'coldtwin.test'
  truckId: string
  /** 'synthetic' marks a simulated alert, so nobody acts on a demo */
  source: SensorMessage['source']
  ts: number
  alert: Omit<Alert, 'sinceTs'>
}

/** empty list = valid; an empty URL means "not configured" */
export function validateWebhook(url: string): string[] {
  if (!url) return []
  try {
    const u = new URL(url)
    const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1'
    if (u.protocol === 'https:' || (u.protocol === 'http:' && local)) return []
  } catch {
    // falls through to the message
  }
  return ['Webhook URL must start with https:// (http:// only for localhost).']
}

/** alerts to send now; an alert that flickers is not sent again within repeatS. Updates lastSent. */
export function dueAlerts(active: Alert[], lastSent: Map<string, number>, ts: number, repeatS: number): Alert[] {
  return active.filter((a) => {
    // sinceTs changes only when the alert is raised again
    if (a.sinceTs !== ts || ts - (lastSent.get(a.id) ?? -Infinity) < repeatS) return false
    lastSent.set(a.id, ts)
    return true
  })
}

/** returns a status line for the dashboard; never throws */
export async function postWebhook(url: string, body: WebhookBody): Promise<string> {
  const at = new Date().toLocaleTimeString()
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    })
    return res.ok ? `Delivered at ${at}` : `Failed at ${at}: the receiver answered ${res.status}`
  } catch {
    return `Failed at ${at}: no answer. Check the URL, and that the receiver accepts requests from a browser (CORS).`
  }
}
