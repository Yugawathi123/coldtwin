import { afterEach, expect, it, vi } from 'vitest'
import type { Alert } from '../src/decision/alerts'
import { dueAlerts, postWebhook, validateWebhook, type WebhookBody } from '../src/store/webhook'

const alert = (id: string, sinceTs: number): Alert => ({ id, sinceTs, title: 't', cause: 'c', confidence: 0.9, action: 'a', etaMin: null })
afterEach(() => vi.unstubAllGlobals())

it('accepts https, local http, or nothing', () => {
  for (const ok of ['', 'https://example.com/hook', 'http://localhost:9000/x']) expect(validateWebhook(ok)).toEqual([])
  for (const bad of ['http://example.com', 'example.com', 'javascript:alert(1)']) expect(validateWebhook(bad)).toHaveLength(1)
})

it('sends an alert once when it fires, not while it stays on or flickers', () => {
  const sent = new Map<string, number>()
  const ids = (a: Alert[], ts: number) => dueAlerts(a, sent, ts, 900).map((x) => x.id)
  expect(ids([alert('power', 100)], 100)).toEqual(['power'])
  expect(ids([alert('power', 100)], 160)).toEqual([])
  expect(ids([alert('power', 220), alert('excursion', 220)], 220)).toEqual(['excursion'])
  expect(ids([alert('power', 1100)], 1100)).toEqual(['power'])
})

it('posts JSON and reports failures instead of throwing', async () => {
  const body: WebhookBody = { type: 'coldtwin.alert', truckId: 'A', source: 'synthetic', ts: 1, alert: alert('power', 1) }
  const fetch = vi.fn().mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false, status: 500 }).mockRejectedValueOnce(new Error('x'))
  vi.stubGlobal('fetch', fetch)
  expect(await postWebhook('https://x.example', body)).toMatch(/^Delivered/)
  expect(JSON.parse(fetch.mock.calls[0]![1].body)).toMatchObject({ truckId: 'A', source: 'synthetic', alert: { id: 'power' } })
  expect(await postWebhook('https://x.example', body)).toMatch(/500/)
  expect(await postWebhook('https://x.example', body)).toMatch(/no answer/)
})
