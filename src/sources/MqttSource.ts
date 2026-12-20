// Real ESP32 data (docs/DATA_SCHEMA.md) over MQTT on WebSocket. Not yet tried against real hardware.
import type { MqttClient } from 'mqtt'
import { validateMessage } from '../twin/ingest'
import type { CommandMessage, SensorMessage } from '../types'
import type { DataSource } from './DataSource'

export class MqttSource implements DataSource {
  private client: MqttClient | null = null
  private wanted = false
  private listeners = new Set<(m: SensorMessage) => void>()
  private statusListeners = new Set<(status: string) => void>()

  /** brokerUrl is a WebSocket URL, e.g. wss://broker.example:8884/mqtt */
  constructor(
    private brokerUrl: string,
    private truckId: string,
  ) {}

  start(): void {
    this.stop()
    this.status('Connecting…')
    this.wanted = true
    void this.connect()
  }
  private async connect(): Promise<void> {
    try {
      // loaded on demand: only live trucks need the MQTT client
      const { default: mqtt } = await import('mqtt')
      if (!this.wanted || this.client) return // stopped while loading
      this.client = mqtt.connect(this.brokerUrl)
    } catch (err) {
      return this.status(`Cannot connect: ${(err as Error).message}`)
    }
    this.client.on('connect', () => {
      this.status('Connected')
      this.client?.subscribe(`coldtwin/${this.truckId}/telemetry`)
    })
    this.client.on('message', (_topic, payload) => this.receive(payload.toString()))
    this.client.on('offline', () => this.status('Offline, retrying…'))
    this.client.on('error', (err) => this.status(`Error: ${err.message}`))
  }
  /** drops anything that is not a valid message for this truck */
  receive(payload: string): void {
    let raw: unknown
    try {
      raw = JSON.parse(payload)
    } catch {
      return
    }
    const msg = validateMessage(raw)
    if (msg && msg.truckId === this.truckId) this.listeners.forEach((l) => l(msg))
  }
  /** connection state, for the dashboard */
  onStatus(listener: (status: string) => void): void {
    this.statusListeners.add(listener)
  }
  private status(status: string): void {
    this.statusListeners.forEach((l) => l(status))
  }
  stop(): void {
    this.wanted = false
    this.client?.end()
    this.client = null
  }
  onMessage(listener: (m: SensorMessage) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  sendCommand(cmd: CommandMessage): void {
    this.client?.publish(`coldtwin/${this.truckId}/cmd`, JSON.stringify(cmd))
  }
}
