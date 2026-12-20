import { useRef, useState, type FormEvent } from 'react'
import { Accessibility, FileUp, Pencil, Plus, Search, Sun, Trash2 } from 'lucide-react'
import { confirmed, guestMark, openSeats, type Guest, type SeatingEvent } from '../domain'
import { guestHeader, parseGuests } from '../csv'
import Modal from './Modal'

interface Props {
  event: SeatingEvent
  change: (next: SeatingEvent) => void
}
type Edit = { kind: 'add' | 'import' } | { kind: 'edit' | 'remove'; guest: Guest }

function GuestForm({ event, change, guest, close }: Props & { guest?: Guest; close: () => void }) {
  const [issue, setIssue] = useState('')
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const values = new FormData(e.currentTarget)
    const id = guest?.id ?? String(values.get('id')).trim()
    const name = String(values.get('name')).trim()
    if (!id || !name) return setIssue('A guest ID and display name are required.')
    if (!guest && event.guests.some(g => g.id === id)) return setIssue('This guest ID is already in use.')
    const updated: Guest = {
      id, display_name: name, group_id: String(values.get('group')).trim() || null,
      status: values.get('status') === 'confirmed' ? 'confirmed' : 'cancelled',
      prefers_warm: values.has('warm'), requires_accessible: values.has('access'),
    }
    const guests = guest ? event.guests.map(g => g.id === guest.id ? updated : g) : [...event.guests, updated]
    if (guests.filter(g => g.status === 'confirmed').length > 400) return setIssue('Up to 400 guests can be confirmed.')
    change({ ...event, guests })
    close()
  }

  return <Modal title={guest ? 'Edit guest' : 'Add guest'} close={close}>
    <form onSubmit={save} className="stack">
      <label>Display name<input name="name" defaultValue={guest?.display_name} required placeholder="Synthetic alias" /></label>
      <div className="form-pair">
        <label>Guest ID<input name="id" readOnly={!!guest} defaultValue={guest?.id} placeholder="Unique ID" required /></label>
        <label>Group ID<input name="group" defaultValue={guest?.group_id ?? ''} placeholder="Optional" /></label>
      </div>
      <label>RSVP<select name="status" defaultValue={guest?.status ?? 'confirmed'}>
        <option value="confirmed">Confirmed</option><option value="cancelled">Cancelled</option>
      </select></label>
      <label className="check"><input type="checkbox" name="access" defaultChecked={guest?.requires_accessible} />Requires accessible seating</label>
      <label className="check"><input type="checkbox" name="warm" defaultChecked={guest?.prefers_warm} />Prefers warmth</label>
      <p className="small">A preference can be missed. Use a required zone rule for a guest who must be warm.</p>
      {issue && <p role="alert" className="error">{issue}</p>}
      <div className="actions"><button type="button" className="secondary" onClick={close}>Cancel</button>
        <button className="primary">{guest ? 'Save guest' : 'Add guest'}</button></div>
    </form>
  </Modal>
}

function ImportGuests({ event, change, close }: Props & { close: () => void }) {
  const [text, setText] = useState<string>()
  const [issue, setIssue] = useState('')
  const [replace, setReplace] = useState(false)
  const selection = useRef(0)
  async function read(file?: File) {
    const version = ++selection.current
    setIssue('')
    setText(undefined)
    if (!file) return
    if (file.size > 512 * 1024) return setIssue('Select a CSV of 512 KiB or less.')
    try {
      const data = await file.text()
      if (selection.current === version) setText(data)
    } catch {
      if (selection.current === version) setIssue('Could not read the file. Try a UTF-8 CSV.')
    }
  }
  const parsed = text === undefined ? undefined : parseGuests(text, replace ? [] : event.guests)
  const all = replace ? parsed?.guests ?? [] : [...event.guests, ...(parsed?.guests ?? [])]
  const remaining = new Set(all.map(g => g.id))
  const rules = event.rules.filter(rule => rule.guest_ids.every(id => remaining.has(id)))
  const removed = event.rules.length - rules.length
  return <Modal title="Import guests" close={close}>
    <div className="stack">
      <p className="muted">Use synthetic aliases only. Include guest_id and display_name. The other columns are optional.</p>
      <code className="csv-header">{guestHeader}</code>
      <a className="link" download="guests.csv" href={'data:text/csv;charset=utf-8,' + encodeURIComponent(guestHeader + '\r\nG001,Guest 1,,confirmed,false,true\r\n')}>Download a CSV example</a>
      <label>CSV file<input type="file" accept=".csv,text/csv" onChange={e => read(e.target.files?.[0])} /></label>
      <label>Import mode<select value={replace ? 'replace' : 'add'} onChange={e => setReplace(e.target.value === 'replace')}>
        <option value="add">Add to the guest list</option>
        <option value="replace">Replace the guest list</option>
      </select></label>
      {issue && <p role="alert" className="error">{issue}</p>}
      {parsed && (parsed.errors.length ? <div className="error" role="alert">
        {parsed.errors.slice(0, 12).map((error, i) => <p key={i}>{error}</p>)}
        {parsed.errors.length > 12 && <p>And {parsed.errors.length - 12} more errors.</p>}
      </div> : <div className="small">
        {parsed.guests.length} guests ready. {replace && 'Current guests will be replaced. '}
        {removed > 0 && <strong>{removed} rules will be removed because their guests are missing.</strong>}
      </div>)}
      <div className="actions">
        <button className="secondary" onClick={close}>Cancel</button>
        <button className="primary" disabled={!parsed?.guests.length} onClick={() => {
          change({ ...event, guests: all, rules })
          close()
        }}>{replace ? 'Replace guests' : 'Import guests'}</button>
      </div>
    </div>
  </Modal>
}

export default function Guests({ event, change }: Props) {
  const [edit, setEdit] = useState<Edit>()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const visible = event.guests.filter(g => (filter === 'all' || g.status === filter)
    && [g.id, g.display_name, g.group_id].some(s => s?.toLowerCase().includes(query.trim().toLowerCase())))
  const count = confirmed(event).length
  const seats = openSeats(event)
  const close = () => setEdit(undefined)
  const options = { event, change, close }
  const keep = edit?.kind === 'remove' ? event.rules.filter(r => !r.guest_ids.some(id => id === edit.guest.id)) : []
  return <>
    <div className="title-row">
      <div><h1>Guests</h1><p className="stats">{count} confirmed · {seats} available seats · {event.guests.length - count} cancelled</p></div>
      <div className="actions">
        <button className="secondary" onClick={() => setEdit({kind: 'import'})}><FileUp />Import CSV</button>
        <button className="primary" onClick={() => setEdit({kind: 'add'})}><Plus />Add guest</button>
      </div>
    </div>
    {count > seats && <p className="warning">{count - seats} more seats needed. Add capacity in Venue before generating a plan.</p>}
    <section className="paper">
      <div className="toolbar">
        <label className="search"><Search /><input aria-label="Search guests" placeholder="Name, ID or group" value={query} onChange={e => setQuery(e.target.value)} /></label>
        <select className="field" aria-label="Filter by RSVP" value={filter} onChange={e => setFilter(e.target.value)}>
          <option value="all">All RSVPs</option><option value="confirmed">Confirmed</option><option value="cancelled">Cancelled</option>
        </select>
      </div>
      <div className="people">
        <div className="person headings"><span>Guest</span><span>Group</span><span>Guest needs</span><span>RSVP</span><span>Actions</span></div>
        {visible.map(g => <div className="person" key={g.id}>
          <div className="row"><span className="avatar">{guestMark(g)}</span>
            <div><strong>{g.display_name}</strong><p className="small">{g.id}</p></div></div>
          <span className="muted">{g.group_id || '—'}</span>
          <div className="needs">
            {g.requires_accessible && <span><Accessibility />Accessible seat</span>}
            {g.prefers_warm && <span><Sun />Prefers warmth</span>}
            {!g.requires_accessible && !g.prefers_warm && <span className="muted">—</span>}
          </div>
          <span className={'phase capitalize ' + (g.status === 'confirmed' ? 'positive' : '')}>{g.status}</span>
          <div className="row">
            <button className="icon" aria-label={'Edit ' + g.display_name + ' (' + g.id + ')'} onClick={() => setEdit({kind: 'edit', guest: g})}><Pencil /></button>
            <button className="icon" aria-label={'Remove ' + g.display_name + ' (' + g.id + ')'} onClick={() => setEdit({kind: 'remove', guest: g})}><Trash2 /></button>
          </div>
        </div>)}
        {!visible.length && <p className="notice" role="status">No guests to show.</p>}
      </div>
    </section>
    {edit?.kind === 'import' && <ImportGuests {...options} />}
    {edit?.kind === 'add' && <GuestForm {...options} />}
    {edit?.kind === 'edit' && <GuestForm guest={edit.guest} {...options} />}
    {edit?.kind === 'remove' && <Modal title="Remove guest?" close={close}>
      <p>{edit.guest.display_name} will be removed along with {event.rules.length - keep.length} linked rules. To keep the rules, edit the RSVP to Cancelled.</p>
      <div className="actions mt-5"><button className="secondary" onClick={close}>Keep guest</button>
        <button className="primary" onClick={() => {
          change({ ...event, guests: event.guests.filter(g => g.id !== edit.guest.id), rules: keep })
          close()
        }}>Remove guest</button></div>
    </Modal>}
  </>
}
