import type { Truth } from '../sim/model'
import type { FromWorker, ToWorker } from '../sim/worker'
import type { CommandMessage, FaultSpec, Product, Scenario, SensorMessage } from '../types'
import type { DataSource } from './DataSource'

export class SyntheticSource implements DataSource {
  private worker: Worker | null = null
  private listeners = new Set<(m: SensorMessage) => void>()
  private truthListeners = new Set<(t: Truth, ts: number) => void>()
  private batchListeners = new Set<(done: boolean) => void>()

  constructor(
    private scenario: Scenario,
    private products: Product[],
    private truckId: string,
    private speed: number,
  ) {}

  start(): void {
    this.stop()
    this.worker = new Worker(new URL('../sim/worker.ts', import.meta.url), { type: 'module' })
    this.worker.onmessage = (e: MessageEvent<FromWorker>) => {
      for (const { msg, truth } of e.data.ticks) {
        // truth first, so a listener handling msg can pair them
        this.truthListeners.forEach((l) => l(truth, msg.ts))
        this.listeners.forEach((l) => l(msg))
      }
      this.batchListeners.forEach((l) => l(e.data.done))
    }
    this.post({ type: 'start', scenario: this.scenario, products: this.products, truckId: this.truckId, speed: this.speed })
  }
  stop(): void {
    this.worker?.terminate()
    this.worker = null
  }
  onMessage(listener: (m: SensorMessage) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }
  /** validation panel only */
  onTruth(listener: (t: Truth, ts: number) => void): void {
    this.truthListeners.add(listener)
  }
  onBatchEnd(listener: (done: boolean) => void): void {
    this.batchListeners.add(listener)
  }
  sendCommand(cmd: CommandMessage): void {
    this.post({ type: 'command', cmd })
  }
  setSpeed(speed: number): void {
    this.speed = speed
    this.post({ type: 'speed', speed })
  }
  setPaused(paused: boolean): void {
    this.post({ type: 'pause', paused })
  }
  inject(fault: FaultSpec): void {
    this.post({ type: 'inject', fault })
  }
  private post(m: ToWorker): void {
    this.worker?.postMessage(m)
  }
}
