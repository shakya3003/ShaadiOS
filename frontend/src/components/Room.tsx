import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Accessibility, Armchair, LayoutGrid, List, LockKeyhole, Search, Snowflake, Sun, Wind, X } from 'lucide-react'
import { confirmed, guestMark, occupants, type Plan, type SeatingEvent, type Table, type Zone } from '../domain'

const icons = { warm: Sun, neutral: Wind, cold: Snowflake }
export function Climate({ zone }: { zone: Zone }) {
  const Icon = icons[zone]
  return <span className={'climate ' + zone}><Icon size={15} aria-hidden />{zone}</span>
}

interface Props {
  event: SeatingEvent
  plan?: Plan
  selected?: string
  affected?: Set<string>
  onSelect: (id: string | undefined) => void
}

export function Room({ event, plan, selected, onSelect, affected }: Props) {
  const [query, setQuery] = useState('')
  const [view, setView] = useState<'floor' | 'list'>('floor')
  const needle = query.trim().toLowerCase()
  const guests = confirmed(event)
  const hits = guests.filter(g => (g.display_name + ' ' + g.id).toLowerCase().includes(needle))
  const matches = new Set(hits.map(g => g.id))
  const seated = occupants(event, plan?.assignments ?? {})
  const visibleList = view === 'list' || (!!needle && !plan)
  const activeTable = useRef<HTMLButtonElement>(null)
  const zones = new Map(event.tables.map(t => [t.id, t.zone]))
  useEffect(() => {
    if (!visibleList && selected && event.tables.length > 4) {
      activeTable.current?.scrollIntoView?.({ block: 'nearest' })
    }
  }, [selected, visibleList, event.tables.length])

  function tableCard(table: Table) {
    const rows = seated.get(table.id) ?? []
    const count = table.capacity <= 12 ? table.capacity : 0
    const capacity = table.capacity + (table.capacity === 1 ? ' seat' : ' seats')
    const used = rows.filter(g => g.requires_accessible).length
    const accessible = used + ' of ' + table.accessible_slots + ' accessible slots used'
    const match = plan && needle && rows.some(g => matches.has(g.id))
    const active = table.id === selected
    return <button key={table.id} type="button" ref={active ? activeTable : undefined}
      aria-label={'Table ' + table.id + ' · ' + (table.available ? table.zone : 'closed') + ' · ' + rows.length + ' of ' + capacity + ' · ' + accessible}
      aria-pressed={active}
      data-affected={affected?.has(table.id) || undefined}
      className={['table-place', table.available ? table.zone : 'closed', active ? 'chosen' : '', match ? 'found' : '', needle && !match ? 'muted-seat' : ''].join(' ')}
      onClick={() => onSelect(active ? undefined : table.id)}>
      <span className={count ? 'round-table' : 'round-table summary-table'}>
        {Array.from({ length: count }, (_, i) => {
          const guest = rows[i]
          const mark = guest ? guestMark(guest) : ''
          return <span key={i} className={'seat' + (guest ? ' taken' : '') + (needle && guest && matches.has(guest.id) ? ' hit' : '')}
            aria-hidden style={{ '--angle': (i + .5) * 360 / count + 'deg', '--chars': Math.max(1, mark.length) } as CSSProperties}>
            <span>{mark}</span>
          </span>
        })}
        <span className="table-face">
          <span className="table-name" title={table.id}>{table.id}</span>
          <span className="seat-count">
            {table.available ? <><Armchair size={14} />{plan ? rows.length + ' / ' + table.capacity : capacity}</>
              : <><LockKeyhole size={13} />Closed</>}
          </span>
        </span>
      </span>
      <span className="table-tag">
        <Climate zone={table.zone} />
        {table.accessible_slots > 0 && <span className="access" title={accessible}><Accessibility size={15} />{plan && used + '/'}{table.accessible_slots}</span>}
      </span>
      {affected?.has(table.id) && <span className="move-tag">Moves in draft</span>}
    </button>
  }

  return <section className="paper room" aria-label="Seating chart">
    <div className="toolbar">
      <div className="segmented">
        <button aria-pressed={!visibleList} onClick={() => { setView('floor'); if (!plan) setQuery('') }}><LayoutGrid />Floor plan</button>
        <button aria-pressed={visibleList} onClick={() => setView('list')}><List />Guest list</button>
      </div>
      <label className="search"><Search aria-hidden />
        <input value={query} onChange={e => setQuery(e.target.value)} aria-label="Find a guest" placeholder="Find a guest" />
        {query && <button type="button" onClick={() => setQuery('')} aria-label="Clear search"><X /></button>}
      </label>
    </div>
    {needle && !hits.length && <p className="notice" role="status">No guest matches “{query}”.</p>}
    {!visibleList && needle && !!hits.length && <div className="results">
      {hits.map(g => <button key={g.id} onClick={() => onSelect(plan!.assignments[g.id])}>
        {g.display_name} · Table {plan!.assignments[g.id]}
      </button>)}
    </div>}
    {visibleList ? <div className="roster">
      {hits.map(g => <div className="roster-row" key={g.id}>
        <span className="avatar">{guestMark(g)}</span>
        <span className="grow">{g.display_name}<small className="block muted">{g.id}</small></span>
        {g.requires_accessible && <Accessibility size={17} aria-label="Requires accessible seating" />}
        {g.prefers_warm && (plan && zones.get(plan.assignments[g.id]) !== 'warm'
          ? <span className="missed"><Sun />Missed warmth</span> : <Sun size={16} aria-label="Prefers warmth" />)}
        {plan ? <button className="link" onClick={() => { onSelect(plan.assignments[g.id]); setView('floor') }}>Table {plan.assignments[g.id]}</button>
          : <span className="muted">Unassigned</span>}
      </div>)}
    </div> : <div className={'floor' + (event.tables.length > 4 ? ' large-floor' : '')}>
      {event.tables.map(tableCard)}
      {!event.tables.length && <p className="notice">Add tables in Venue to start planning.</p>}
    </div>}
  </section>
}
