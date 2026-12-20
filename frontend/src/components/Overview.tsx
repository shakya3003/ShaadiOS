import { useEffect, useRef } from 'react'
import { Accessibility, Armchair, CheckCircle2, Clock3, HeartHandshake, Pencil, ShieldCheck, Sun, UsersRound, X } from 'lucide-react'
import { confirmed, guestMark, occupants, seconds, type Result, type SeatingEvent } from '../domain'
import { Climate } from './Room'

interface Props {
  event: SeatingEvent
  result?: Result
  version?: number
  selected?: string
  editTable?: () => void
  failHeater?: () => void
  onClose: () => void
}

export function Overview({ event, result, version, selected, onClose, editTable, failHeater }: Props) {
  const guests = confirmed(event)
  const table = event.tables.find(t => t.id === selected)
  const plan = result?.plan
  const rows = occupants(event, plan?.assignments ?? {}).get(selected ?? '') ?? []
  const active = new Set(guests.map(g => g.id))
  const required = event.rules.filter(r => r.guest_ids.every(id => active.has(id)))
  const zoneRules = new Map(required.filter(r => r.type === 'allowed_zone').map(r => [r.guest_ids[0], r.zone]))
  const slots = event.tables.reduce((sum, t) => sum + (t.available ? t.accessible_slots : 0), 0)
  const details = useRef<HTMLElement>(null)
  useEffect(() => {
    if (selected && window.innerWidth <= 800) details.current?.scrollIntoView?.({block:'start'})
  }, [selected])
  if (table) return <aside ref={details} className="paper overview" aria-label="Table details">
    <div className="row spread"><h2>Table {table.id}</h2><button className="icon" aria-label="Close table details" onClick={onClose}><X /></button></div>
    <div className="row mt-4"><Climate zone={table.zone} />{table.available ? rows.length + ' of ' + table.capacity + ' seated' : 'Closed'}</div>
    <p className="row muted mt-2"><Accessibility />{rows.filter(g => g.requires_accessible).length} of {table.accessible_slots} accessible slots in use</p>
    {(editTable || failHeater) && <div className="actions justify-start mt-4">
      {editTable && <button className="secondary" onClick={editTable}><Pencil />Edit table</button>}
      {failHeater && <button className="secondary" onClick={failHeater}>Heater failed</button>}
    </div>}
    {failHeater && <p className="small mt-2">Change {table.id} to cold and keep all seats open.</p>}
    <div className="mt-5 table-guests">
      {rows.map(g => <div className="roster-row" key={g.id}>
        <span className="avatar">{guestMark(g)}</span>
        <span className="grow">{g.display_name}
          <small className="block muted">{g.id}{g.group_id && ' · ' + g.group_id}</small>
          {zoneRules.has(g.id) && <small className="block">{zoneRules.get(g.id) === 'warm' ? 'Requires warmth' : 'Requires ' + zoneRules.get(g.id) + ' zone'}</small>}
          {g.prefers_warm && <small className={table.zone === 'warm' ? 'block muted' : 'missed'}>{table.zone === 'warm' ? 'Warmth met' : 'Missed warmth'}</small>}
        </span>
        {g.requires_accessible && <Accessibility aria-label="Requires accessible seating" />}
      </div>)}
      {!rows.length && <p className="muted">No guests seated here yet.</p>}
    </div>
  </aside>

  return <aside className="paper overview" aria-label="Plan overview">
    <div className="row spread"><h2>Plan overview</h2>
      <span className={'phase' + (plan ? ' positive' : '')}>{version ? 'Approved v' + version : plan ? 'Draft' : 'Unseated'}</span>
    </div>
    {plan && result ? <>
      <div className="success mt-5"><CheckCircle2 />{plan.status === 'OPTIMAL' ? 'Optimal' : 'Feasible'} plan</div>
      <div className="detail"><ShieldCheck />Hard violations<strong>{plan.validation.hard_violations}</strong></div>
      <div className="detail"><UsersRound />Seated<strong>{Object.keys(plan.assignments).length} / {guests.length}</strong></div>
      <div className="detail"><Accessibility />Accessible slots used<strong>{guests.filter(g => g.requires_accessible).length} / {slots}</strong></div>
      <div className="detail"><Sun />Warmth met<strong>{plan.metrics.warm_met} / {plan.metrics.warm_requested}</strong></div>
      <div className="detail"><Sun />Missed warmth<strong>{plan.metrics.missed_warm}</strong></div>
      <div className="detail"><HeartHandshake />Family splits<strong>{plan.metrics.family_splits}</strong></div>
      <div className="detail"><Clock3 />Round trip<strong>{seconds(result.elapsed)}</strong></div>
      <p className="small mt-4">Solver {seconds(plan.solver_ms)} · Penalty {plan.metrics.preference_penalty}</p>
      <p className="small mt-1">Request {plan.request_id}</p>
    </> : <>
      <div className="count-panel">
        <div className="row spread"><span>Guests seated</span><strong>0 / {guests.length}</strong></div>
        <div className="track" />
        <p>Generate a plan to assign seats.</p>
      </div>
      <p className="eyebrow">Guest needs</p>
      <div className="detail"><Accessibility />Accessible seating<strong>{guests.filter(g => g.requires_accessible).length}</strong></div>
      <div className="detail"><Sun />Prefer warmth<strong>{guests.filter(g => g.prefers_warm).length}</strong></div>
      <div className="detail"><HeartHandshake />Required pairs<strong>{required.filter(r => r.type !== 'allowed_zone').length}</strong></div>
      <div className="detail"><Armchair />Required zones<strong>{zoneRules.size}</strong></div>
    </>}
    <div className="hint"><img src="/marigold.svg" alt="" width="28" height="28" /><span>Select a table to inspect seats and guest needs.</span></div>
  </aside>
}
