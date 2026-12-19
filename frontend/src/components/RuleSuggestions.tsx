import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, LoaderCircle } from 'lucide-react'
import { bedrockEnabled, suggestRules } from '../api/suggestions'
import type { SeatingEvent } from '../domain'
import { examplesFor, instructions, limit, localIntent, proposals, type Suggestion } from '../instructions'
import Modal from './Modal'
import { RuleSummary } from './RuleSummary'

interface Props {
  event: SeatingEvent
  change: (event: SeatingEvent) => void
  close: () => void
}

interface Review {
  revision: number
  intents: unknown
  rows: Suggestion[]
}

export default function RuleSuggestions({ event, change, close }: Props) {
  const [text, setText] = useState('')
  const [bedrock, setBedrock] = useState(false)
  const [busy, setBusy] = useState(false)
  const [issue, setIssue] = useState('')
  const [review, setReview] = useState<Review>()
  const pending = useRef<AbortController | null>(null)
  const field = useRef<HTMLTextAreaElement>(null)
  const summary = useRef<HTMLParagraphElement>(null)
  const examples = useMemo(() => examplesFor(event), [event])
  const tooLong = text.length > limit
  const canUseExample = examples && (!text.trim() || Object.values(examples).includes(text))
  const guests = useMemo(() => new Map(event.guests.map(g => [g.id, g])), [event])
  const count = review?.rows.filter(row => row.status === 'New').length ?? 0

  useEffect(() => () => pending.current?.abort(), [])
  useEffect(() => { (review ? summary : field).current?.focus() }, [review])

  function edit(value: string) {
    setIssue('')
    setText(value)
    field.current?.focus()
  }

  async function preview() {
    if (pending.current) return
    setIssue('')
    const controller = new AbortController()
    pending.current = controller
    try {
      const revision = event.input_revision
      const lines = instructions(text, event)
      if (bedrock) setBusy(true)
      const intents = import.meta.env.DEV && bedrock
        ? await suggestRules(lines, revision, controller.signal)
        : lines.map(localIntent)
      if (!controller.signal.aborted) setReview({ revision, intents, rows: proposals(event, lines, intents) })
    } catch (error) {
      if (controller.signal.aborted) return
      setBedrock(false)
      setIssue((error as Error).message)
    } finally {
      pending.current = null
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  function confirm() {
    if (!review || !count) return
    try {
      const rows = proposals(event, instructions(text, event), review.intents)
      if (event.input_revision !== review.revision || JSON.stringify(rows) !== JSON.stringify(review.rows)) {
        throw new Error('The rules changed. Review your instructions again.')
      }
      const added = rows.filter(row => row.status === 'New').map(row => row.rule)
      change({ ...event, rules: [...event.rules, ...added] })
      close()
    } catch (error) {
      setReview(undefined)
      setIssue((error as Error).message)
    }
  }

  return <Modal title={review ? 'Review rules' : 'Describe rules'} close={close}>
    {review ? <div className="stack">
      <p tabIndex={-1} ref={summary}>{count
        ? 'Check each required rule. Adding rules won’t move any guests until you approve a plan.'
        : 'These rules are already in the list. Nothing to add.'}</p>
      <p className="rule-phrases">{text}</p>
      <ol aria-label="Proposed rules" className="proposed">
        {review.rows.map(({rule, status}) => <li className="rule" key={rule.id}>
          <RuleSummary rule={rule} guests={guests} />
          <span className={'phase ' + (status === 'New' ? 'positive' : '')}>{status}</span>
        </li>)}
      </ol>
      <div className="actions rule-confirm">
        <button className="link mr-auto" onClick={close}>Cancel</button>
        <button className="secondary" onClick={() => setReview(undefined)}>Back to edit</button>
        {count > 0 && <button className="primary" onClick={confirm}>
          <Check />Add {count} {count === 1 ? 'rule' : 'rules'}</button>}
      </div>
    </div> : <div className="stack">
      <p>Describe who must sit together, sit apart or have a warm, neutral or cold table. Use a confirmed guest’s name or <strong>#guest_id</strong>.</p>
      <div>
        <label>Seating instructions
          <textarea rows={4} value={text} ref={field} onChange={e => edit(e.target.value)}
            disabled={busy} spellCheck={false} autoComplete="off" aria-describedby="rule-help" aria-invalid={tooLong || !!issue}
            placeholder={examples?.English ?? 'Keep Meera and Ishan together.'} />
        </label>
        <div className="row spread small mt-2" id="rule-help">
          <span>One rule per sentence · Up to 8 rules</span><span>{text.length}/{limit}</span>
        </div>
      </div>
      {canUseExample ?
        <div className="example-actions">
          <button className="secondary" disabled={busy} onClick={() => edit(examples.English)}>English example</button>
          <button className="secondary" disabled={busy} onClick={() => edit(examples.Hinglish)}>Hinglish example</button>
        </div> : <details className="phrase-help">
          <summary>See example phrases</summary>
          <p className="rule-phrases">{examples?.English ?? 'Keep Asha and Ravi together. Seat Zara and Noor apart. Meera needs a warm table.'}</p>
          <p className="rule-phrases">{examples?.Hinglish ?? 'Asha aur Ravi ko saath bithao. Zara aur Noor ko alag bithao. Meera ko warm table chahiye.'}</p>
        </details>}
      {import.meta.env.DEV && bedrockEnabled() && <label className="check">
        <input type="checkbox" checked={bedrock} disabled={busy} onChange={e => setBedrock(e.target.checked)} />
        Try Amazon Bedrock
      </label>}
      <p className="small">{import.meta.env.DEV && bedrock
        ? 'Sends phrases with matched names replaced to Amazon Nova Lite in Sydney. Use synthetic data only. AWS charges may apply.'
        : 'English and Hinglish phrases are checked in this browser. Only confirmed rules are saved.'}</p>
      {(tooLong || issue) && <p className="error" role="alert">
        {tooLong ? 'Shorten your instructions to ' + limit + ' characters or fewer.' : issue}
      </p>}
      <div className="actions">
        <button className="secondary" onClick={close}>Cancel</button>
        <button className="primary" disabled={busy || tooLong || !text.trim()} onClick={preview}>
          {busy ? <><LoaderCircle className="animate-spin" />Checking rules…</> : 'Preview rules'}</button>
      </div>
    </div>}
  </Modal>
}
