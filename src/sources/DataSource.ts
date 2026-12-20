import type { CommandMessage, SensorMessage } from '../types'

export interface DataSource {
  start(): void
  stop(): void
  /** returns an unsubscribe function */
  onMessage(listener: (msg: SensorMessage) => void): () => void
  sendCommand(cmd: CommandMessage): void
}
