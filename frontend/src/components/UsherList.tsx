import { ArrowLeft, ArrowRight } from 'lucide-react'
import type { Snapshot } from '../workspace'

export default function UsherList({ approved, close }: { approved: Snapshot; close: () => void }) {
  const names = new Map(approved.event.guests.map(g => [g.id, g.display_name]))
  const departures = new Map<string, typeof approved.plan.moved_guests>()
  for (const move of approved.plan.moved_guests) {
    if (!departures.has(move.old_table_id)) departures.set(move.old_table_id, [])
    departures.get(move.old_table_id)!.push(move)
  }
  return <main className="page usher">
    <div className="title-row">
      <div>
        <h1>Usher list</h1>
        <p className="stats"><span className="phase positive">Approved v{approved.version}</span>
          {approved.plan.moved_guests.length} {approved.plan.moved_guests.length === 1 ? 'guest' : 'guests'} changing tables</p>
      </div>
      <button className="secondary" onClick={close}><ArrowLeft />Back to plan</button>
    </div>
    <div className="venue-grid">
      {[...departures].sort(([a], [b]) => a.localeCompare(b)).map(([from, moves]) =>
        <section key={from} className="paper venue-table" aria-label={'From table ' + from}>
          <h2>From table {from}</h2>
          {moves.map(row => <div className="roster-row" key={row.guest_id}>
            <span className="grow">{names.get(row.guest_id)}</span>
            <ArrowRight aria-label="to" /><strong>Table {row.new_table_id}</strong>
          </div>)}
        </section>
      )}
    </div>
  </main>
}
