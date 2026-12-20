import { useState, type FormEvent } from 'react'
import { Armchair, Check, RotateCcw } from 'lucide-react'
import { confirmed, type Guest, type SeatingEvent } from '../domain'
import { fitSizes, layout, numberedEvent, resizeGuests, type LayoutInput } from '../layout'
import Modal from './Modal'

interface Props {
  event: SeatingEvent
  approved?: SeatingEvent
  protect: boolean
  change: (event: SeatingEvent) => void
  create: (event: SeatingEvent) => void
  editGuests: () => void
  close: () => void
}

function defaults(event: SeatingEvent, keep: boolean): LayoutInput {
  const standard = event.tables.find(t => t.available)?.capacity ?? 10
  const attendance = confirmed(event).length
  return {
    guests: String(keep ? attendance : attendance || 1),
    seats: String(standard),
    count: keep && event.tables.length ? String(event.tables.length) : undefined,
    sizes: keep ? event.tables.map(t => String(t.capacity)) : {},
  }
}

function Cancellations({ people, count, selected, choose }: {
  people: Guest[]
  count: number
  selected: Set<string>
  choose: (ids: Set<string>) => void
}) {
  const [query, setQuery] = useState('')
  const complete = selected.size === count
  const needle = query.trim().toLowerCase()
  const matches = complete
    ? people.filter(g => selected.has(g.id))
    : people.filter(g => (g.display_name + ' ' + g.id).toLowerCase().includes(needle))
  return <fieldset className="cancel-rsvps">
    <legend>Choose {count} {count === 1 ? 'RSVP' : 'RSVPs'} to cancel</legend>
    <p className="small">Guests stay on the list. Their rules pause while cancelled.</p>
    <div className="row spread">
      <span className="small" role="status">{selected.size} of {count} selected</span>
      {selected.size > 0 ? <button type="button" className="link" onClick={() => { setQuery(''); choose(new Set()) }}>Clear selection</button>
        : !needle && <button type="button" className="link" onClick={() => choose(new Set(people.slice(-count).map(g => g.id)))}>
          Select last {count}</button>}
    </div>
    {!complete && people.length > 8 && <input type="search" aria-label="Find attendees to cancel" placeholder="Search by name or ID"
      value={query} onChange={e => setQuery(e.target.value)} />}
    <div className="rsvp-choices" key={String(complete)}>
      {matches.map(g => <label className="check" key={g.id}>
        <input type="checkbox" checked={selected.has(g.id)}
          onChange={e => {
            const next = new Set(selected)
            if (e.target.checked) next.add(g.id)
            else next.delete(g.id)
            choose(next)
          }} />
        {g.display_name} · {g.id}
      </label>)}
      {!matches.length && <p className="small">No matching confirmed guests.</p>}
    </div>
  </fieldset>
}

export default function CustomSetup({ event, approved, protect, change, create, editGuests, close }: Props) {
  const attending = confirmed(event)
  const [keep, setKeep] = useState(protect)
  const existingList = useState(() => defaults(event, true))
  const newList = useState(() => defaults(event, false))
  const [input, setInput] = keep ? existingList : newList
  const [cancel, setCancel] = useState(new Set<string>())
  const [replacing, setReplacing] = useState(false)
  const target = Number(input.guests)
  const people = keep ? resizeGuests(event, target, cancel, approved?.guests) : undefined
  const current = keep ? { ...event, guests:people ?? event.guests } : undefined
  const preview = layout(input, current, keep ? approved?.tables.map(t => t.id) : undefined)
  const { guests, count, tables, spare, issue } = preview
  const fit = fitSizes(preview)
  const extra = spare < 0 ? Math.ceil(-spare / Number(input.seats)) : 0
  const delta = keep && Number.isInteger(target) && target > 0 && target <= 400 ? target - attending.length : 0
  const unchanged = keep && !delta && tables.length === event.tables.length
    && tables.every((table, i) => table.capacity === event.tables[i].capacity)
  const disabled = !!issue || unchanged || (keep && !people)

  function save(e: FormEvent) {
    e.preventDefault()
    if (disabled) return
    if (current) change({ ...current, tables })
    else if (protect) return setReplacing(true)
    else create(numberedEvent(guests, tables))
    close()
  }

  if (replacing) return <Modal title="Replace this event?" close={close}>
    <div className="stack">
      <p>Starting a new list replaces the current guests, tables, rules and any approved plan saved in this browser.</p>
      <strong>{guests} numbered {guests === 1 ? 'guest' : 'guests'} · {count} {count === 1 ? 'table' : 'tables'} · {guests + spare} {guests + spare === 1 ? 'seat' : 'seats'}</strong>
      <div className="actions">
        <button className="secondary" onClick={() => setReplacing(false)}>Back to setup</button>
        <button className="primary" onClick={() => { create(numberedEvent(guests, tables)); close() }}>Replace event</button>
      </div>
    </div>
  </Modal>

  return <Modal title="Custom setup" close={close}>
    <form onSubmit={save} className="stack layout-form" noValidate>
      <div className="segmented" aria-label="Guest list source" role="group">
        <button type="button" aria-pressed={!keep} onClick={() => setKeep(false)}>New guest list</button>
        <button type="button" aria-pressed={keep} onClick={() => setKeep(true)}>Current list</button>
      </div>
      {keep ? <div className="row spread layout-current">
        <span><strong>{attending.length} confirmed</strong> · Keep guests and rules</span>
        <button type="button" className="link" onClick={editGuests}>Edit guests</button>
      </div> : <p className="small">Start with numbered guests and open, neutral tables. You can edit names in Guests and zones in Venue.</p>}
      <div className="layout-fields">
        <label>Guest count<input type="number" inputMode="numeric" min={1} max={400} required
          value={input.guests} onChange={e => { setInput({...input, guests:e.target.value}); setCancel(new Set()) }} /></label>
        <label>Seats per table<input type="number" inputMode="numeric" min={1} required
          value={input.seats} onChange={e => setInput({...input, seats:e.target.value, sizes:{}})} /></label>
        <label>Table count<input type="number" inputMode="numeric" min={keep ? Math.max(1,event.tables.length) : 1} max={50}
          required value={input.count ?? (count || '')} onChange={e => setInput({...input, count:e.target.value})} /></label>
      </div>
      <div className="layout-auto small">
        {input.count === undefined ? <span>Table count adjusts automatically.</span>
          : <button type="button" className="link" onClick={() => setInput({...input, count:undefined, sizes:{}})}>
            <RotateCcw />Reset sizes and count</button>}
        <span>Up to 400 guests · 50 tables</span>
      </div>
      {delta > 0 && <p className="small">Adds {delta} new numbered {delta === 1 ? 'guest' : 'guests'}. Existing RSVPs stay the same.</p>}
      {delta < 0 && <Cancellations people={attending} count={-delta} selected={cancel} choose={setCancel} />}
      {issue ? <div className="warning layout-warning" role="alert">
        <span className="grow">{issue}</span>
        {extra > 0 && count + extra <= 50 && <button className="secondary" type="button"
          onClick={() => setInput({...input, count:String(count + extra), sizes:tables.map(t => String(t.capacity))})}>
          Add {extra} {extra === 1 ? 'table' : 'tables'}</button>}
      </div>
        : <div className="layout-total" role="status">
          <Armchair />
          <div className="grow"><strong>{guests + spare} {guests + spare === 1 ? 'seat' : 'seats'} for {guests} {guests === 1 ? 'guest' : 'guests'}</strong>
            <p>{spare === 0 ? 'Exact fit' : spare + (spare === 1 ? ' spare seat' : ' spare seats')}</p>
          </div>
          {fit && <button type="button" className="secondary" onClick={() => setInput({...input,count:String(count),sizes:fit})}>
            Fit exactly</button>}
        </div>}
      {!!tables.length && <fieldset className="layout-sizes">
        <legend>Individual table sizes</legend>
        <p className="small">Edit one table below or use Seats per table to resize all open tables.</p>
        <div className="size-grid">
          {tables.map((table, i) => <label key={table.id}>
            <span>{table.id}</span>
            {table.available ? <input type="number" inputMode="numeric" min={Math.max(1, table.accessible_slots)} required
              aria-label={'Seats at table ' + table.id} value={input.sizes[i] ?? input.seats}
              onChange={e => setInput({...input, count:String(count), sizes:{...input.sizes,[i]:e.target.value}})} />
              : <span className="small">Closed</span>}
          </label>)}
        </div>
      </fieldset>}
      <div className="actions">
        <button type="button" className="secondary" onClick={close}>Cancel</button>
        <button className="primary" disabled={disabled}>
          <Check />{keep ? delta ? 'Apply changes' : 'Apply sizes' : protect ? 'Review setup' : 'Create setup'}
        </button>
      </div>
    </form>
  </Modal>
}
