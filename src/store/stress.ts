import { create } from 'zustand'
import type { StressMessage } from '../validation/stress'

interface StressState {
  rows: StressMessage[]
  started: boolean
  failed: boolean
  start(): void
}

/** results are kept while the page is open, so leaving the Validation screen does not restart the runs */
export const useStress = create<StressState>()((set, get) => ({
  rows: [],
  started: false,
  failed: false,
  start() {
    if (get().started) return
    set({ started: true, failed: false, rows: [] })
    const worker = new Worker(new URL('../validation/worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<StressMessage>) => set({ rows: [...get().rows, e.data] })
    worker.onerror = () => {
      worker.terminate()
      set({ started: false, failed: true })
    }
  },
}))
