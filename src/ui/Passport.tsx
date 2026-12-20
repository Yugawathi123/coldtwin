import QRCode from 'qrcode'
import { useEffect, useState } from 'react'
import { decodeQr, encodeQr, firstBroken, ORIGIN_LABEL, type PassportEntry } from '../decision/passport'
import s from './App.module.css'
import { Card, Status, clock, useTruck } from './common'

function Records({ chain, broken }: { chain: PassportEntry[]; broken: number }) {
  return (
    <div className={s.scroll}>
    <table className={s.table}>
      <thead>
        <tr>
          <th>Trip time</th>
          <th>Core °C (±2σ)</th>
          <th>Worst shelf life</th>
          <th>Alerts</th>
          <th>Source</th>
          <th>Hash</th>
        </tr>
      </thead>
      <tbody>
        {chain.map(({ record: [t, core, sigma, rsl, alerts, source], hash }, i) => (
          <tr key={i}>
            <td>{clock(t)}</td>
            <td>
              {core.toFixed(2)} ± {(2 * sigma).toFixed(2)}
            </td>
            <td>{rsl.toFixed(2)} days</td>
            <td>{alerts || '—'}</td>
            <td>{ORIGIN_LABEL[source]}</td>
            <td className={`${s.mono} ${s.hash}`}>
              {hash} {i === broken && <Status level="bad">Mismatch</Status>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
    </div>
  )
}

function useBroken(chain: PassportEntry[]) {
  const [broken, setBroken] = useState<number | null>(null)
  useEffect(() => {
    let live = true
    void firstBroken(chain).then((i) => live && setBroken(i))
    return () => void (live = false)
  }, [chain])
  return broken
}

export function Passport() {
  const truck = useTruck()!
  const [tampered, setTampered] = useState<PassportEntry[] | null>(null)
  const [qr, setQr] = useState('')
  const chain = tampered ?? truck.chain
  const broken = useBroken(chain)
  const final = truck.chain.at(-1)
  const tripId = truck.snap?.tripId

  useEffect(() => setTampered(null), [truck.truckId, truck.config])
  useEffect(() => {
    if (!final || !tripId) return setQr('')
    let live = true
    const link = encodeQr({ tripId, latestHash: final.hash, recordCount: truck.chain.length, source: final.record[5] })
    QRCode.toDataURL(`${location.origin}${location.pathname}#passport=${link}`, { width: 260 }).then(
      (url) => live && setQr(url),
      () => live && setQr('full'),
    )
    return () => void (live = false)
  }, [final?.hash, tripId])

  const tamper = () => {
    const i = Math.floor(truck.chain.length / 2)
    setTampered(
      truck.chain.map((e, j) => {
        if (j !== i) return e
        const [t, core, ...rest] = e.record
        return { ...e, record: [t, core - 2, ...rest] }
      }),
    )
  }

  return (
    <>
      <div className={s.grid}>
        <Card title="Chain status">
          {chain.length === 0 || broken === null ? (
            'No records yet'
          ) : broken === -1 ? (
            <Status level="ok">Chain intact</Status>
          ) : (
            <Status level="bad">Broken at record {broken + 1}</Status>
          )}
          <p className={s.muted}>
            One record every 15 minutes; each hash covers the previous one. Tamper-evident: it shows that a record was changed, not who made it. {truck.done ? 'Trip sealed.' : 'Trip in progress.'}
          </p>
          <div className={s.row}>
            <button className={s.button} disabled={!truck.chain.length} onClick={tamper}>
              Tamper a record
            </button>
            <button className={s.button} disabled={!tampered} onClick={() => setTampered(null)}>
              Restore
            </button>
          </div>
        </Card>
        <Card title="Scan to view">
          {qr === 'full' ? (
            <Status level="bad">QR full: the passport link is too long for a QR code</Status>
          ) : (
            qr && <img src={qr} alt="QR code linking to the passport summary" />
          )}
          <p className={s.muted}>Carries the trip ID, latest hash, record count and data source. The records stay in this dashboard.</p>
        </Card>
      </div>
      <Card title="Records">
        <Records chain={chain} broken={broken ?? -1} />
      </Card>
    </>
  )
}

export function PassportView({ encoded }: { encoded: string }) {
  const p = decodeQr(encoded)
  if (!p) return <main className={s.page}>This passport link is not readable.</main>
  return (
    <main className={s.page}>
      <h1>Freshness Passport</h1>
      <Card title={`Trip ${p.tripId}`}>
        <p>
          <span className={s.badge}>{ORIGIN_LABEL[p.source]}</span>
        </p>
        <p>
          Records so far: <b>{p.recordCount}</b>
        </p>
        <p>
          Latest hash: <span className={`${s.mono} ${s.hash}`}>{p.latestHash}</span>
        </p>
        <p className={s.muted}>
          This record is tamper-evident. To check it, compare this hash with the hash of record {p.recordCount} on the operator's Passport screen: if
          they differ, a record was changed. The link does not prove who made the record.
        </p>
      </Card>
    </main>
  )
}
