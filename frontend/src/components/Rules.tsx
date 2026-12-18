import { useState, type FormEvent } from 'react'
import { Link2, MapPin, Pencil, Plus, Trash2, Unlink2 } from 'lucide-react'
import { confirmed, type Rule, type SeatingEvent, type Zone } from '../domain'
import { nextIds, ruleError, zones } from '../setup'
import Modal from './Modal'

interface Props {
  event: SeatingEvent
  change: (event: SeatingEvent) => void
}

const labels = { together: 'Sit together', separate: 'Sit apart', allowed_zone: 'Required zone' }
const icons = { together: Link2, separate: Unlink2, allowed_zone: MapPin }

function RuleForm({ event, change, rule, close }: Props & { rule?: Rule; close: () => void }) {
  const [kind, setKind] = useState<Rule['type']>(rule?.type ?? 'together')
  const [issue, setIssue] = useState('')
  const options = event.guests.map(g => <option key={g.id} value={g.id}>
    {g.display_name} · {g.id}{g.status === 'cancelled' ? ' (cancelled)' : ''}
  </option>)

  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const id = rule?.id ?? nextIds('R', event.rules.map(r => r.id), 1)[0]
    const a = String(data.get('first'))
    const updated: Rule = kind === 'allowed_zone'
      ? { id, type: kind, guest_ids: [a], zone: data.get('zone') as Zone }
      : { id, type: kind, guest_ids: [a, String(data.get('second'))] }
    const rules = rule ? event.rules.map(r => r.id === rule.id ? updated : r) : [...event.rules, updated]
    const message = ruleError(event.guests, rules)
    if (message) return setIssue(message)
    change({ ...event, rules })
    close()
  }

  return <Modal title={rule ? 'Edit rule' : 'Add rule'} close={close}>
    <form onSubmit={save} className="stack">
      <label>Rule type<select value={kind} onChange={e => { setKind(e.target.value as Rule['type']); setIssue('') }}>
        {Object.entries(labels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      <label>{kind === 'allowed_zone' ? 'Guest' : 'First guest'}<select name="first" required defaultValue={rule?.guest_ids[0] ?? ''}>
        <option value="">Choose a guest</option>{options}
      </select></label>
      {kind === 'allowed_zone'
        ? <label key="zone">Required zone<select name="zone" defaultValue={rule?.type === 'allowed_zone' ? rule.zone : 'warm'}>
          {zones.map(z => <option key={z} value={z}>{z === 'warm' ? 'Requires warmth' : 'Requires a ' + z + ' table'}</option>)}
        </select></label>
        : <label key="pair">Second guest<select name="second" required defaultValue={rule?.guest_ids[1] ?? ''}>
          <option value="">Choose a guest</option>{options}
        </select></label>}
      <p className="small">Rules are mandatory for confirmed guests. A cancelled RSVP pauses the related rules.</p>
      {issue && <p role="alert" className="error">{issue}</p>}
      <div className="actions"><button type="button" className="secondary" onClick={close}>Cancel</button>
        <button className="primary">Save rule</button></div>
    </form>
  </Modal>
}

export default function Rules({ event, change }: Props) {
  const [edit, setEdit] = useState<{rule?: Rule}>()
  const [remove, setRemove] = useState<Rule>()
  const guests = new Map(event.guests.map(g => [g.id, g]))
  const active = (r: Rule) => r.guest_ids.every(id => guests.get(id)?.status === 'confirmed')
  return <>
    <div className="title-row">
      <div><h1>Seating rules</h1><p className="stats">{event.rules.filter(active).length} active rules · {confirmed(event).filter(g => g.prefers_warm).length} prefer warmth</p></div>
      <button className="primary" disabled={!event.guests.length} onClick={() => setEdit({})}><Plus />Add rule</button>
    </div>
    <section className="paper rules">
      <div className="hint"><img src="/marigold.svg" width="25" height="25" alt="" />
        <span><strong>Requires warmth</strong> limits a guest to warm tables. <strong>Prefers warmth</strong> is a preference you can set under Guests. Family grouping is also a preference.</span></div>
      {event.rules.map(rule => {
        const Icon = icons[rule.type]
        return <div className="rule" key={rule.id}>
          <span className="avatar"><Icon /></span>
          <div className="grow"><strong>{rule.type === 'allowed_zone'
            ? rule.zone === 'warm' ? 'Requires warmth' : 'Requires a ' + rule.zone + ' table'
            : labels[rule.type]}</strong>
            <p className="muted">{rule.guest_ids.map(id => guests.get(id)?.display_name + ' (' + id + ')').join(' & ')}</p></div>
          <span className={'phase ' + (active(rule) ? 'positive' : '')}>{active(rule) ? 'Required' : 'Inactive'}</span>
          <button className="icon" aria-label={'Edit rule ' + rule.id} onClick={() => setEdit({rule})}><Pencil /></button>
          <button className="icon" aria-label={'Remove rule ' + rule.id} onClick={() => setRemove(rule)}><Trash2 /></button>
        </div>
      })}
      {!event.rules.length && <p className="notice">No pair or zone rules yet. Accessibility still applies.</p>}
    </section>
    {edit && <RuleForm event={event} change={change} rule={edit.rule} close={() => setEdit(undefined)} />}
    {remove && <Modal title="Remove this rule?" close={() => setRemove(undefined)}>
      <p>{labels[remove.type]} · {remove.guest_ids.map(id => guests.get(id)?.display_name).join(' & ')}</p>
      <div className="actions mt-5"><button className="secondary" onClick={() => setRemove(undefined)}>Keep rule</button>
        <button className="primary" onClick={() => {
          change({ ...event, rules: event.rules.filter(r => r.id !== remove.id) })
          setRemove(undefined)
        }}>Remove rule</button></div>
    </Modal>}
  </>
}
