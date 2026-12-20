import type { Params } from '../data'

/** in-place radix-2 FFT; length must be a power of two */
export function fft(re: number[], im: number[]): void {
  const n = re.length
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1
    for (; j & bit; bit >>= 1) j ^= bit
    j ^= bit
    if (i < j) {
      ;[re[i], re[j]] = [re[j]!, re[i]!]
      ;[im[i], im[j]] = [im[j]!, im[i]!]
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < len / 2; k++) {
        const c = Math.cos(ang * k)
        const s = Math.sin(ang * k)
        const a = i + k
        const b = a + len / 2
        const tr = re[b]! * c - im[b]! * s
        const ti = re[b]! * s + im[b]! * c
        re[b] = re[a]! - tr
        im[b] = im[a]! - ti
        re[a] = re[a]! + tr
        im[a] = im[a]! + ti
      }
    }
  }
}

export interface Spectrum {
  h1: number
  h3: number
  h5: number
  irms: number
  thd: number
  healthScore: number
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x))
const rms = (x: number[]) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length)

/** null when the burst is unusable (start-up surge or wrong length) */
export function analyzeBurst(samples: number[], p: Params): Spectrum | null {
  const n = samples.length
  if (n < 2 || n & (n - 1)) return null
  const half = n / 2
  if (rms(samples.slice(0, half)) > p.compressor.surgeRatio * rms(samples.slice(half))) return null
  const re = samples.map((v, i) => v * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n)))
  const im = new Array<number>(n).fill(0)
  fft(re, im)
  // Hann window: main-lobe energy = amplitude² · n² · 0.375 / 4
  const amplitude = (hz: number) => {
    const bin = Math.round((hz * n) / p.sim.sampleHz)
    let energy = 0
    for (let k = bin - p.compressor.binHalfWidth; k <= bin + p.compressor.binHalfWidth; k++) energy += re[k]! ** 2 + im[k]! ** 2
    return (2 * Math.sqrt(energy)) / (n * Math.sqrt(0.375))
  }
  const [h1, h3, h5] = [1, 3, 5].map((h) => amplitude(h * p.sim.mainsHz)) as [number, number, number]
  if (h1 <= 0) return null
  const irms = rms(samples)
  const thd = Math.hypot(h3, h5) / h1
  const c = p.compressor
  const healthScore = Math.min(
    clamp01(1 - (thd - c.thdBaseline) / c.thdRange),
    clamp01(1 - Math.max(0, irms / p.refrigeration.iNomA - c.irmsTolerance) / c.irmsRange),
  )
  return { h1, h3, h5, irms, thd, healthScore }
}

export const dutyCycle = (history: (0 | 1)[]) =>
  history.length ? history.reduce<number>((s, v) => s + v, 0) / history.length : 0
