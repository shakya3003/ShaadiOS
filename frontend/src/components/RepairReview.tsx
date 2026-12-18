import { ArrowRight, GitCompareArrows, LoaderCircle } from 'lucide-react'
import { changes, type Changes } from '../changes'
import { occupants, seconds, type Guest, type Result, type SeatingEvent } from '../domain'
import type { Snapshot } from '../workspace'
import { heaterBound } from '../heater'

interface Props {
  approved: Snapshot
  event: SeatingEvent
  draft: Result
  diff: Changes
  fresh?: Result
  busy: boolean
  retry: boolean
  compare: () => void
}

function people(rows: Guest[]) {
  return rows.map(g => g.display_name).join(', ')
}

function comparison(moves: number, other: number) {
  if (moves === other) return `Both plans move ${moves} ${moves === 1 ? 'guest' : 'guests'}.`
  const delta = Math.abs(moves - other)
  return `Repair moves ${delta} ${moves < other ? 'fewer' : 'more'} ${delta === 1 ? 'guest' : 'guests'} than a fresh plan.`
}

export function RepairReview({ approved, event, draft, diff, fresh, busy, retry, compare }: Props) {
  const { moved, stayed, arrivals, cancellations, affected, lost, gained, missed } = diff
  const proposed = occupants(event, draft.plan.assignments)
  const bound = heaterBound(approved, event)
  const other = fresh && changes(
    { event: approved.event, assignments: approved.plan.assignments },
    { event, assignments: fresh.plan.assignments },
  )
  const plans = [approved, draft, ...(fresh ? [fresh] : [])]
  const stats: [string, (value: Result) => string | number][] = [
    ['Solver status', ({ plan }) => plan.status === 'OPTIMAL' ? 'Optimal' : 'Feasible'],
    ['Hard violations', ({ plan }) => plan.validation.hard_violations],
    ['Warmth met', ({ plan: { metrics: m } }) => m.warm_met + ' / ' + m.warm_requested],
    ['Family splits', ({ plan }) => plan.metrics.family_splits],
    ['Penalty', ({ plan }) => plan.metrics.preference_penalty],
    ['Round trip', result => seconds(result.elapsed)],
  ]
  return <section className="paper repair" aria-label="Review repair">
    <div className="review-grid">
      <div>
        <div className="row spread"><h2>Review repair</h2><span className="phase">Draft</span></div>
        <p className="review-count">{moved.length} move · {stayed} stay · {draft.plan.validation.hard_violations} hard violations</p>
        <p className="small">Affected tables · {affected.size ? [...affected].sort().join(', ') : 'No moves'}</p>
        {bound && <section className="heater-proof" aria-label="Minimum moves">
          <strong>At least {bound.minimum} moves · {moved.length === bound.minimum ? 'Minimum reached' : moved.length + ' proposed'}</strong>
          <p>{people(bound.required)} must leave {bound.table} to stay warm.
            {!!bound.companions.length && ' ' + people(bound.companions) + ' must go with them.'}
            {' '}Every open table is full, so {bound.minimum / 2} other {bound.minimum === 2
              ? 'guest must fill the empty seat' : 'guests must fill the empty seats'}.</p>
        </section>}
        <div className="move-rows">
          {moved.map(({ guest, from, to }) => <div className="row" key={guest.id}>
            <span className="grow">{guest.display_name}<small className="muted"> · {guest.id}</small></span>
            <span>{from}</span><ArrowRight aria-label="to" /><strong>{to}</strong>
          </div>)}
          {!!arrivals.length && <p><strong>Arrivals · {arrivals.length}</strong> {arrivals.map(({ guest, to }) =>
            guest.display_name + ' → ' + to).join(', ')}</p>}
          {!!cancellations.length && <p><strong>Cancellations · {cancellations.length}</strong> {cancellations.map(({ guest, from }) =>
            guest.display_name + ' from ' + from).join(', ')}</p>}
        </div>
        {!!missed.length && <p className="small mt-3">Missed warmth · {people(missed)}</p>}
        {!!lost.length && <p className="small">Lost warmth · {lost.length === missed.length ? 'All ' + lost.length + ' listed above' : people(lost)}</p>}
        {!!gained.length && <p className="small">Gained warmth · {people(gained)}</p>}
      </div>
      <div>
        <table aria-label="Plan comparison">
          <thead><tr><th scope="col">Metric</th><th scope="col">v{approved.version}</th>
            <th scope="col">Repair</th>{other && <th scope="col">Fresh</th>}</tr></thead>
          <tbody>
            <tr><th scope="row">Moves</th><td>—</td><td>{moved.length}</td>{other && <td>{other.moved.length}</td>}</tr>
            {stats.map(([label, value]) => <tr key={label}><th scope="row">{label}</th>
              {plans.map(p => <td key={p.plan.plan_id}>{value(p)}</td>)}</tr>)}
          </tbody>
        </table>
        {other ? <p className="comparison-result" role="status">{comparison(moved.length, other.moved.length)} Moves counted from v{approved.version}.</p>
          : <div className="compare-action">
            <button className="secondary" onClick={compare} disabled={busy}>
              {busy ? <><LoaderCircle className="animate-spin" />Comparing…</> :
                <><GitCompareArrows />{retry ? 'Retry comparison' : 'Compare fresh plan'}</>}
            </button>
            <p className="small">Solve the same changes from scratch. Only the repair can be approved.</p>
          </div>}
      </div>
    </div>
    <details>
      <summary>Preview seating by table</summary>
      <div className="preview-tables">
        {event.tables.map(t => {
          const seated = proposed.get(t.id) ?? []
          return <div key={t.id}>
            <strong>Table {t.id} · {t.available ? t.zone + ' · ' + seated.length + ' / ' + t.capacity : 'closed'}</strong>
            <p className="small">{people(seated)}</p>
          </div>
        })}
      </div>
    </details>
    <p className="small">The chart below still shows approved version {approved.version}.</p>
  </section>
}
