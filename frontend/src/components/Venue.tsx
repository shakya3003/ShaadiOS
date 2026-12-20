import { useState, type FormEvent } from 'react'
import { Accessibility, Armchair, Pencil, Plus, Trash2 } from 'lucide-react'
import { confirmed, openSeats, type SeatingEvent, type Table, type Zone } from '../domain'
import { nextIds, tableError, zones } from '../setup'
import Modal from './Modal'
import { Climate } from './Room'

interface Props {
  event: SeatingEvent
  change: (event: SeatingEvent) => void
  reserved?: string[]
}

export function TableForm({ event, change, table, close, reserved = [] }: Props & {table?: Table; close: () => void}) {
  const [issue, setIssue] = useState('')
  const [replace, setReplace] = useState(false)
  const limit = replace ? 50 : 50 - event.tables.length
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = new FormData(e.currentTarget)
    const settings = {
      capacity: Number(form.get('seats')), accessible_slots: Number(form.get('slots')),
      zone: form.get('zone') as Zone, available: form.has('open'),
    }
    const error = tableError(settings)
    if (error) return setIssue(error)
    if (table) {
      change({ ...event, tables: event.tables.map(t => t.id === table.id ? { ...t, ...settings } : t) })
    } else {
      const count = Number(form.get('count'))
      if (!Number.isInteger(count) || count < 1 || count > limit) return setIssue('Choose a table count within the 50-table limit.')
      const ids = nextIds('T', [...event.tables.map(t => t.id), ...reserved], count)
      const tables = replace ? [] : event.tables
      change({ ...event, tables: [...tables, ...ids.map(id => ({ id, ...settings }))] })
    }
    close()
  }
  return <Modal title={table ? 'Edit table ' + table.id : 'Generate tables'} close={close}>
    <form className="stack" onSubmit={save}>
      {!table && <>
        <label>Venue change<select value={replace ? 'replace' : 'add'} onChange={e => setReplace(e.target.value === 'replace')}>
          <option value="add">Add to existing tables</option><option value="replace">Replace all tables</option>
        </select></label>
        <label>Table count<input name="count" type="number" defaultValue={1} min={1} max={limit} required /></label>
        <p className="small">{replace ? 'This replaces the venue with new table IDs.' :
          limit ? 'Add up to ' + limit + ' tables. Existing IDs stay the same.' : 'The venue already has 50 tables.'}</p>
      </>}
      <div className="form-pair">
        <label>Seats per table<input name="seats" type="number" required min={1} defaultValue={table?.capacity ?? 10} /></label>
        <label>Accessible slots<input name="slots" type="number" required min={0} defaultValue={table?.accessible_slots ?? 0} /></label>
      </div>
      <label>Table zone<select name="zone" defaultValue={table?.zone ?? 'neutral'}>
        {zones.map(z => <option key={z} value={z}>{z[0].toUpperCase() + z.slice(1)}</option>)}
      </select></label>
      <label className="check"><input type="checkbox" name="open" defaultChecked={table?.available ?? true} />Open for seating</label>
      <p className="small">Cold tables can still seat guests. Closed tables cannot.</p>
      {issue && <p className="error" role="alert">{issue}</p>}
      <div className="actions"><button type="button" className="secondary" onClick={close}>Cancel</button>
        <button className="primary" disabled={!table && !limit}>{table ? 'Save table' : replace ? 'Replace tables' : 'Add tables'}</button></div>
    </form>
  </Modal>
}

export default function Venue(props: Props) {
  const { event, change } = props
  const [edit, setEdit] = useState<{ table?: Table }>()
  const [remove, setRemove] = useState<Table>()
  const open = event.tables.filter(t => t.available)
  const accessible = open.reduce((sum, table) => sum + table.accessible_slots, 0)
  const needed = confirmed(event).filter(g => g.requires_accessible).length
  const seats = openSeats(event)
  return <>
    <div className="title-row">
      <div><h1>Venue</h1>
        <div className="stats"><span>{open.length} open tables</span><span><Armchair />{seats} seats</span>
          <span><Accessibility />{accessible} accessible slots</span></div>
      </div>
      <button className="primary" onClick={() => setEdit({})}><Plus />Generate tables</button>
    </div>
    {(needed > accessible || confirmed(event).length > seats) && <p className="warning">
      The guest list needs {confirmed(event).length} seats, including {needed} accessible slots. Increase capacity or reopen a table.
    </p>}
    <section aria-label="Tables" className="venue-grid">
      {event.tables.map(t => <article key={t.id} className="paper venue-table">
        <div className="row spread"><h2>Table {t.id}</h2><Climate zone={t.zone} /></div>
        <p className="stats"><span><Armchair />{t.capacity} seats</span>
          <span><Accessibility />{t.accessible_slots} accessible</span></p>
        <div className="row spread mt-6">
          <span className={'phase ' + (t.available ? 'positive' : '')}>{t.available ? 'Open' : 'Closed'}</span>
          <div className="row">
            <button className="secondary" aria-label={'Edit table ' + t.id} onClick={() => setEdit({ table: t })}><Pencil />Edit</button>
            <button className="icon" aria-label={'Remove table ' + t.id} onClick={() => setRemove(t)}><Trash2 /></button>
          </div>
        </div>
      </article>)}
      {!event.tables.length && <p>Generate tables to set up your venue.</p>}
    </section>
    {edit && <TableForm {...props} table={edit.table} close={() => setEdit(undefined)} />}
    {remove && <Modal title={'Remove table ' + remove.id + '?'} close={() => setRemove(undefined)}>
      <p>Close the table instead if you plan to reopen it later.</p>
      <div className="actions mt-5"><button className="secondary" onClick={() => setRemove(undefined)}>Keep table</button>
        <button className="primary" onClick={() => {
          change({ ...event, tables: event.tables.filter(t => t.id !== remove.id) })
          setRemove(undefined)
        }}>Remove table</button></div>
    </Modal>}
  </>
}
