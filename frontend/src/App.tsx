import { useEffect, useRef, useState } from 'react'
import { AlertCircle, Armchair, Check, ChevronDown, ClipboardList, Flower2, LayoutGrid, LoaderCircle, SlidersHorizontal, Sparkles, UsersRound } from 'lucide-react'
import { optimize, type PlanError } from './api/client'
import { ApiStatus } from './components/ApiStatus'
import CustomSetup from './components/CustomSetup'
import Guests from './components/Guests'
import Modal from './components/Modal'
import { Overview } from './components/Overview'
import { RepairReview } from './components/RepairReview'
import { Room } from './components/Room'
import Rules from './components/Rules'
import Venue, { TableForm } from './components/Venue'
import UsherList from './components/UsherList'
import { changes } from './changes'
import { downloadCsv } from './csv'
import { useStoredWorkspace } from './useStoredWorkspace'
import { confirmed, openSeats, type SeatingEvent } from './domain'
import { samples, withLateGuests } from './samples'
import { canApprove, requestData, ticketFor } from './workspace'

export default function App() {
  const [page, setPage] = useState('Seating plan')
  const [selected, setSelected] = useState<string>()
  const [usher, setUsher] = useState(false)
  const [replacement, setReplacement] = useState<number>()
  const [setupOpen, setSetupOpen] = useState(false)
  const [tableOpen, setTableOpen] = useState(false)
  const [resetOpen, setResetOpen] = useState(false)
  const [resetNumber, setResetNumber] = useState(0)
  const [exportFailed, setExportFailed] = useState(false)
  const { state, dispatch, warning, reset } = useStoredWorkspace()
  const { index, event, approved, draft, fresh, edited, pending, error } = state
  const busy = !!pending
  const protect = edited || !!draft || !!approved || busy
  const current = useRef<AbortController | null>(null)
  const requestNumber = useRef(0)
  useEffect(() => () => current.current?.abort(), [])
  useEffect(() => setExportFailed(false), [approved])

  function cancelRequest() {
    current.current?.abort()
    current.current = null
    setSelected(undefined)
  }

  function change(next: SeatingEvent) {
    cancelRequest()
    dispatch({ type: 'edit', event: next })
  }

  function load(index: number) {
    cancelRequest()
    dispatch({ type: 'load', index })
    setReplacement(undefined)
    setPage('Seating plan')
  }

  async function generate(compare = false) {
    if (current.current || busy || (compare && (!approved || !draft))) return
    const ticket = ticketFor(state, ++requestNumber.current, compare)
    const controller = new AbortController()
    current.current = controller
    setSelected(undefined)
    dispatch({ type: 'begin', ticket })
    try {
      const result = await optimize(compare ? event : requestData(state), controller.signal)
      dispatch({ type: 'solved', ticket, result })
    } catch (e) {
      if (!controller.signal.aborted) dispatch({ type: 'failed', ticket, error: e as PlanError })
    } finally {
      if (current.current === controller) current.current = null
    }
  }

  function discard() {
    cancelRequest()
    dispatch({ type: 'discard' })
  }

  const chart = approved?.event ?? event
  const guestCount = confirmed(chart).length
  const seatCount = openSeats(chart)
  const visible = approved ?? draft
  const diff = approved && draft && changes(
    { event: approved.event, assignments: approved.plan.assignments },
    { event, assignments: draft.plan.assignments },
  )
  const ready = confirmed(event).length > 0 && event.tables.length > 0
  const selectedTable = event.tables.find(t => t.id === selected)
  const warmTable = approved && selectedTable?.zone === 'warm' && selectedTable.available && selectedTable
  const late = approved && !edited && withLateGuests(index, event)
  if (usher && approved?.plan.moved_guests.length) {
    return <UsherList approved={approved} close={() => setUsher(false)} />
  }
  return <>
    <header className="mast"><div className="page row">
      <div className="brand"><img src="/marigold.svg" width="38" height="38" alt="" />ShaadiOS</div>
      <nav aria-label="Workspace">
        {['Seating plan', 'Guests', 'Venue', 'Rules'].map(item => <button key={item}
          aria-current={page === item ? 'page' : undefined} onClick={() => setPage(item)}>{item}
          {item === 'Seating plan' && approved && edited && <span aria-label="Unapproved edits" className="changed-dot" />}
        </button>)}
      </nav>
      <div className="grow" />
      <ApiStatus />
      <label className="sample">
        <Flower2 />{index === 'custom' ? 'Custom wedding' : samples[index].name}<ChevronDown />
        <select aria-label="Load sample wedding" value={index} onChange={e => {
          const next = Number(e.target.value)
          if (protect) setReplacement(next)
          else load(next)
        }}>
          {index === 'custom' && <option value="custom" disabled>Custom wedding</option>}
          {samples.map((s, i) => <option key={s.name} value={i}>{s.name} · {s.data.guests.length} guests</option>)}
        </select>
      </label>
    </div></header>
    <main className="page">
      {warning && <p role="alert" className="warning mt-5">{warning}</p>}
      {exportFailed && <p role="alert" className="warning mt-5">Could not export the approved plan. Check your browser’s download settings and try again.</p>}
      {page !== 'Seating plan' && approved && <div className="edit-note">
        <span>{edited ? 'Unapproved edits' : 'Approved version ' + approved.version} · Changes stay separate from the approved chart.</span>
        <button className="link" onClick={() => setPage('Seating plan')}>Return to plan</button>
      </div>}
      {page === 'Venue' && <Venue event={event} change={change} reserved={approved?.event.tables.map(t => t.id)} />}
      {page === 'Rules' && <Rules event={event} change={change} />}
      {page === 'Guests' && <Guests event={event} change={change} />}
      {page === 'Seating plan' && <>
        <div className="title-row">
          <div>
            <h1>Seating plan</h1>
            <div className="stats">
              {approved && <span className="phase positive"><Check />Approved v{approved.version}</span>}
              <span><UsersRound />{guestCount} {guestCount === 1 ? 'guest' : 'guests'}</span>
              <span><LayoutGrid />{chart.tables.length} {chart.tables.length === 1 ? 'table' : 'tables'}</span>
              <span><Armchair />{seatCount} {seatCount === 1 ? 'seat' : 'seats'}</span>
            </div>
          </div>
          <div className="actions">
            <button className="secondary" onClick={() => setSetupOpen(true)}><SlidersHorizontal />Custom setup</button>
            {late && <button className="primary" onClick={() => change(late)}>
              <UsersRound />Add {late.guests.length - event.guests.length} late RSVPs
            </button>}
            {approved && <button className="secondary" onClick={() => {
              try { downloadCsv(approved); setExportFailed(false) }
              catch { setExportFailed(true) }
            }}>Export v{approved.version} CSV</button>}
            {!!approved?.plan.moved_guests.length && <button className="secondary" onClick={() => setUsher(true)}>
              <ClipboardList />Usher list
            </button>}
            {(draft || (approved && edited)) && <button className="secondary" onClick={discard}>
              {approved ? 'Discard changes' : 'Discard draft'}
            </button>}
            {draft ? <button className="primary" disabled={!canApprove(state)} onClick={() => {
              setSelected(undefined)
              dispatch({ type: 'approve', id: draft.plan.plan_id })
            }}><Check />{approved ? 'Approve repair' : 'Approve plan'}</button>
              : (!approved || edited) && <button className="primary" disabled={busy || !ready} onClick={() => generate()}>
                {busy ? <><LoaderCircle className="animate-spin" />Finding seats…</>
                  : <><Sparkles />{error ? 'Try again' : approved ? 'Preview repair' : 'Generate plan'}</>}
              </button>}
          </div>
        </div>
        {!ready && <p className="warning">Add confirmed guests and at least one table to generate a plan.</p>}
        {error && <div className="warning" role="alert"><AlertCircle /><span>
          {draft && 'Fresh comparison unavailable. Your repair is still ready. '}{error.message}
          {error.requestId && <small>Request {error.requestId}</small>}</span></div>}
        {busy && !draft && <p role="status" className="progress-note">Checking guest needs and seating rules. This can take about 30 seconds.</p>}
        {approved && edited && !draft && <div className="progress-note">
          <strong>Changes pending · {confirmed(event).length} confirmed for {openSeats(event)} seats. </strong>
          The chart shows approved version {approved.version} until you approve a new plan.
        </div>}
        {approved && draft && diff && <RepairReview approved={approved} event={event} draft={draft} diff={diff}
          fresh={fresh} busy={busy} retry={!!error} compare={() => generate(true)} />}
        <div className="planner">
          <Room key={index + '-' + resetNumber} event={chart} plan={visible?.plan} selected={selected} onSelect={setSelected} affected={diff?.affected} />
          <Overview event={chart} result={visible} version={approved?.version} selected={selected}
            editTable={selectedTable ? () => setTableOpen(true) : undefined}
            onClose={() => setSelected(undefined)} failHeater={warmTable ? () => change({
              ...event, tables: event.tables.map(t => t.id === warmTable.id ? { ...t, zone: 'cold' } : t),
            }) : undefined} />
        </div>
      </>}
    </main>
    {setupOpen && <CustomSetup event={event} protect={protect} change={change}
      approved={approved?.event} close={() => setSetupOpen(false)}
      editGuests={() => { setSetupOpen(false); setPage('Guests') }}
      create={next => {
        cancelRequest()
        dispatch({ type:'custom', event:next })
        setResetNumber(n => n + 1)
      }} />}
    {tableOpen && selectedTable && <TableForm event={event} table={selectedTable} change={change}
      close={() => setTableOpen(false)} />}
    {replacement !== undefined && <Modal title="Load another sample?" close={() => setReplacement(undefined)}>
      <p>Loading {samples[replacement].name} will replace the current event, including any approved plan.</p>
      <div className="actions mt-5"><button className="secondary" onClick={() => setReplacement(undefined)}>Keep event</button>
        <button className="primary" onClick={() => load(replacement)}>Load sample</button></div>
    </Modal>}
    {resetOpen && <Modal title="Reset this event?" close={() => setResetOpen(false)}>
      <p>This clears the saved event, edits and approved seating in this browser and opens the Winter reception sample.</p>
      <div className="actions mt-5">
        <button className="secondary" onClick={() => setResetOpen(false)}>Keep event</button>
        <button className="primary" onClick={() => {
          setResetOpen(false)
          if (!reset()) return
          cancelRequest()
          setPage('Seating plan')
          setResetNumber(n => n + 1)
        }}>Clear event</button>
      </div>
    </Modal>}
    <footer className="page">
      <span>{warning ? 'Check browser storage' : edited || approved || index !== 0 ? 'Saved in this browser' : 'Sample wedding'} · Use synthetic names only</span>
      <button className="link" onClick={() => setResetOpen(true)}>Reset event</button>
    </footer>
  </>
}
