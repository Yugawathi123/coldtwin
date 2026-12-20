import { Area, Line } from 'recharts'
import { params } from '../data'
import { useStress } from '../store/stress'
import { metrics } from '../store/validation'
import { overall, ROW_COUNT, type Row } from '../validation/stress'
import s from './App.module.css'
import { Card, useTruck } from './common'
import { TimeChart } from './TimeChart'

const pct = ([from, to]: [number, number]) => `${(from * 100).toFixed(0)}% → ${(to * 100).toFixed(0)}%`

function Results({ rows, stress }: { rows: Row[]; stress: boolean }) {
  if (!rows.length) return <p className={s.muted}>Waiting for results…</p>
  return (
    <div className={s.scroll}>
      <table className={s.table}>
        <thead>
          <tr>
            <th>Trip</th>
            <th>Core probe</th>
            <th>Mean error</th>
            <th>Max error</th>
            <th>Inside ±2σ</th>
            {stress && (
              <>
                <th>Mean error without self-calibration</th>
                <th>Insulation error, before → after</th>
                <th>Cooling error, before → after</th>
              </>
            )}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={`${r.trip}${r.coreProbe}`}>
              <td>{r.trip}</td>
              <td>{r.coreProbe ? 'Yes' : 'No'}</td>
              <td>{r.maeC.toFixed(3)} °C</td>
              <td>{r.maxC.toFixed(2)} °C</td>
              <td>{r.insidePct.toFixed(1)}%</td>
              {stress && (
                <>
                  <td>{r.maeUncalibratedC.toFixed(3)} °C</td>
                  <td>{pct(r.uaError)}</td>
                  <td>{pct(r.qCoolError)}</td>
                </>
              )}
            </tr>
          ))}
          {[true, false].map((probe) => {
            const group = rows.filter((r) => r.coreProbe === probe)
            if (group.length * 4 !== ROW_COUNT) return null
            const all = overall(group)
            return (
              <tr key={String(probe)}>
                <th>All trips</th>
                <th>{probe ? 'Yes' : 'No'}</th>
                <th>{all.maeC.toFixed(3)} °C</th>
                <th>{all.maxC.toFixed(2)} °C</th>
                <th>{all.insidePct.toFixed(1)}%</th>
                {stress && (
                  <>
                    <th>{all.maeUncalibratedC.toFixed(3)} °C</th>
                    <th />
                    <th />
                  </>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function ThisTruck() {
  const truck = useTruck()
  if (!truck) return null
  if (truck.config.source !== 'synthetic')
    return (
      <Card title="No reference temperature on this truck">
        <p>
          Validation compares the twin with a known true cargo temperature, which only the simulator has. To validate a live truck, put a
          reference probe in a pallet the twin does not read and compare it with the estimate.
        </p>
      </Card>
    )
  const m = metrics(truck.validation)
  return (
    <Card title="This truck: twin estimate against hidden simulator truth">
      <p>
        Mean error <b>{m.maeC.toFixed(3)} °C</b> · Max error <b>{m.maxC.toFixed(3)} °C</b> · Inside ±2σ <b>{m.insidePct.toFixed(1)}%</b>
      </p>
      <TimeChart data={truck.validation.series} height={300}>
        <Area dataKey="band" name="Estimate ±2σ" fill="#0d9488" fillOpacity={0.2} stroke="none" isAnimationActive={false} />
        <Line dataKey="estC" name="Twin estimate" stroke="#0d9488" dot={false} isAnimationActive={false} />
        <Line dataKey="truthC" name="True value" stroke="#0b1b3a" strokeDasharray="5 3" dot={false} isAnimationActive={false} />
      </TimeChart>
      <p className={s.muted}>The truth exists only because this is synthetic data: the twin never sees it.</p>
    </Card>
  )
}

export function Validation() {
  const { rows, started, failed, start } = useStress()
  const x = params.stress
  const of = (stress: boolean) => rows.filter((r) => r.stress === stress).map((r) => r.row)
  return (
    <>
      <Card title="Run the validation">
        <p>
          Runs all 8 simulated trips in this browser, with and without a core probe. The stress test repeats each one {x.runsPerTrip} times with
          different random errors, so it takes a minute or two.
        </p>
        <div className={s.row}>
          <button className={s.primary} disabled={started} onClick={start}>
            {!started ? 'Run all trips' : rows.length < ROW_COUNT ? `Running: ${rows.length} of ${ROW_COUNT} results` : 'Finished'}
          </button>
          {failed && <span role="alert">The run stopped with an error. Try again.</span>}
        </div>
      </Card>
      {started && (
        <>
          <Card title="Stress test with model mismatch">
            <p className={s.muted}>
              The twin starts with insulation and cooling capacity wrong by {x.startErrorMin * 100}–{x.startErrorMax * 100}%. Probes have Gaussian
              noise (σ {x.noiseSigmaC} °C), a random constant bias (σ {x.biasSigmaC} °C) and arrive 1–{x.delaySamplesMax} messages late. Cargo is
              loaded off its setpoint (σ {x.loadSigmaC} °C). A well-sized ±2σ band holds the true value about 95% of the time.
            </p>
            <Results rows={of(true)} stress />
          </Card>
          <Card title="Simulator consistency check">
            <p className={s.muted}>
              The twin starts with the simulator's own values and unbiased sensors. This shows that the code is consistent, not how accurate it would
              be on a real truck.
            </p>
            <Results rows={of(false)} stress={false} />
          </Card>
        </>
      )}
      <ThisTruck />
    </>
  )
}
