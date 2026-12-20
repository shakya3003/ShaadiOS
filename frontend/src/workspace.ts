import { type RequestData, type Result, type SeatingEvent, validPlan } from './domain'
import { sample } from './samples'
import { heaterBound } from './heater'

export type Snapshot = Result & {
  event: SeatingEvent
  version: number
  previous?: Record<string, string>
}

interface Ticket {
  id: number
  revision: number
  base?: string
  compareTo?: string
}

export interface Workspace {
  index: number | 'custom'
  event: SeatingEvent
  edited: boolean
  approved?: Snapshot
  draft?: Result
  fresh?: Result
  pending?: Ticket
  error?: { message: string; requestId?: string }
}

export type Action =
  | { type: 'load'; index: number }
  | { type: 'custom'; event: SeatingEvent }
  | { type: 'edit'; event: SeatingEvent }
  | { type: 'begin'; ticket: Ticket }
  | { type: 'solved'; ticket: Ticket; result: Result }
  | { type: 'failed'; ticket: Ticket; error: NonNullable<Workspace['error']> }
  | { type: 'approve'; id: string }
  | { type: 'discard' }

export function initialWorkspace(index = 0, revision = 1): Workspace {
  return { index, edited: false, event: sample(index, revision) }
}

export function requestData({ event, approved }: Workspace): RequestData {
  return approved ? {
    ...event,
    previous_assignments: approved.plan.assignments,
    prior_plan_id: approved.plan.plan_id,
  } : event
}

export function ticketFor(state: Workspace, id: number, compare = false): Ticket {
  return {
    id, revision: state.event.input_revision, base: state.approved?.plan.plan_id,
    compareTo: compare ? state.draft?.plan.plan_id : undefined,
  }
}

function matches(state: Workspace, ticket: Ticket) {
  return ticket.revision === state.event.input_revision && ticket.base === state.approved?.plan.plan_id
    && (!ticket.compareTo || (state.approved && ticket.compareTo === state.draft?.plan.plan_id))
}

export function canApprove(state: Workspace) {
  if (!state.draft || state.pending || !validPlan(requestData(state), state.draft.plan)) return false
  const bound = state.approved && heaterBound(state.approved, state.event)
  return !bound || state.draft.plan.metrics.move_count >= bound.minimum
}

export function reduce(state: Workspace, action: Action): Workspace {
  const { event, approved, draft, index, pending } = state
  const revision = event.input_revision + 1
  switch (action.type) {
    case 'load':
      return initialWorkspace(action.index, revision)
    case 'custom':
      // A new guest list is a new event. Never reuse the previous plan's guest or table IDs as a repair base.
      return { index: 'custom', edited: true, event: { ...action.event, input_revision: revision } }
    case 'edit':
      return { index, approved, edited: true, event: { ...action.event, input_revision: revision } }
    case 'begin':
      if (pending || !matches(state, action.ticket) || (approved && !state.edited)) return state
      if (draft && !action.ticket.compareTo) return state
      return { ...state, fresh: undefined, error: undefined, pending: action.ticket }
    case 'solved':
    case 'failed':
      if (pending?.id !== action.ticket.id || pending.compareTo !== action.ticket.compareTo
        || !matches(state, action.ticket)) return state
      if (action.type === 'failed') return { ...state, pending: undefined, error: action.error }
      if (!validPlan(pending.compareTo ? event : requestData(state), action.result.plan)
          || (pending.compareTo && [pending.compareTo, pending.base].includes(action.result.plan.plan_id))) {
        return { ...state, pending: undefined, error: { message: 'The result failed verification. Try again.' } }
      }
      if (pending.compareTo) return { ...state, pending: undefined, fresh: action.result }
      const bound = approved && heaterBound(approved, event)
      if (bound && action.result.plan.metrics.move_count < bound.minimum) {
        return { ...state, pending: undefined, error: { message: 'The move count is below the minimum for a full room. Check the tables and rules before retrying.' } }
      }
      return { ...state, pending: undefined, draft: action.result }
    case 'approve':
      if (!draft || draft.plan.plan_id !== action.id || !canApprove(state)) return state
      return {
        index, event, edited: false,
        approved: structuredClone({
          event, ...draft, version: (approved?.version ?? 0) + 1, previous: approved?.plan.assignments,
        }),
      }
    case 'discard':
      if (!approved) return { index, event, edited: state.edited }
      return { index, approved, edited: false, event: { ...structuredClone(approved.event), input_revision: revision } }
  }
}
