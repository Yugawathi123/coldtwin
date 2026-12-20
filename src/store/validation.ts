/** Twin estimate of cargo-core temperature against the simulator's hidden truth. */
export interface Validation {
  n: number
  sumAbsC: number
  maxAbsC: number
  inside: number
  series: { tMin: number; truthC: number; estC: number; band: [number, number] }[]
}

export const emptyValidation = (): Validation => ({ n: 0, sumAbsC: 0, maxAbsC: 0, inside: 0, series: [] })

/** mutates running totals; a series point is kept when `keep` is set */
export function addSample(v: Validation, tMin: number, truthC: number, estC: number, sigmaC: number, keep: boolean): void {
  const err = Math.abs(estC - truthC)
  v.n++
  v.sumAbsC += err
  v.maxAbsC = Math.max(v.maxAbsC, err)
  if (err <= 2 * sigmaC) v.inside++
  if (keep) v.series = [...v.series, { tMin, truthC, estC, band: [estC - 2 * sigmaC, estC + 2 * sigmaC] }]
}

export const metrics = (v: Validation) => ({
  maeC: v.n ? v.sumAbsC / v.n : 0,
  maxC: v.maxAbsC,
  insidePct: v.n ? (100 * v.inside) / v.n : 0,
})
