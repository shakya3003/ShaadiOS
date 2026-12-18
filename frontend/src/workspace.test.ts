import { describe, expect, it } from 'vitest'
import { initialWorkspace, reduce, requestData, canApprove, ticketFor, type Workspace } from './workspace'
import { plan, repaired } from './testPlans'

function approveInitial() {
  const state = initialWorkspace()
  const ticket = ticketFor(state, 1)
  const initial = reduce(reduce(state, {type:'begin', ticket}), {
    type:'solved', ticket, result: { plan: plan(), elapsed: 12 },
  })
  expect(canApprove(initial)).toBe(true)
  return reduce(initial, {type:'approve', id:'draft-1'})
}

function changeZone(state: Workspace) {
  const event = structuredClone(state.event)
  event.tables[0].zone = 'cold'
  return reduce(state, { type:'edit', event })
}

function preview() {
  const state = changeZone(approveInitial())
  const ticket = ticketFor(state, 2)
  return reduce(reduce(state, { type:'begin', ticket }), {
    type:'solved', ticket, result:{plan:repaired(),elapsed:25},
  })
}

describe('draft lifetime', () => {
  it('makes a separate copy and uses only its assignments and ID on a revision', () => {
    const approved = approveInitial()
    const snapshot = approved.approved!
    expect(snapshot.event).not.toBe(approved.event)
    expect(snapshot.event.tables[0]).not.toBe(approved.event.tables[0])
    expect(snapshot.version).toBe(1)
    expect(approved.draft).toBeUndefined()
    const changed = changeZone(approved)
    expect(changed.event.input_revision).toBe(2)
    expect(changed.approved).toBe(snapshot)
    expect(snapshot.event.tables[0].zone).toBe('warm')
    expect(requestData(changed)).toEqual({
      ...changed.event, prior_plan_id:'draft-1', previous_assignments: snapshot.plan.assignments,
    })
  })

  it('ignores competing requests and stale completions, including a late failure', () => {
    const changed = changeZone(approveInitial())
    const ticket = ticketFor(changed, 2)
    const pending = reduce(changed, {type:'begin',ticket})
    const other = ticketFor(changed, 3)
    expect(reduce(pending, {type:'begin', ticket:other})).toBe(pending)
    for (const invalid of [other, {...ticket,revision:1}, {...ticket,base:'other'}]) {
      expect(reduce(pending, {type:'solved',ticket:invalid,result:{plan:repaired(),elapsed:20}})).toBe(pending)
      expect(reduce(pending, {type:'failed',ticket:invalid,error:{message:'late'}})).toBe(pending)
    }
    const next = reduce(pending, {type:'edit',event:pending.event})
    expect(next.pending).toBeUndefined()
    expect(next.event.input_revision).toBe(3)
    expect(reduce(next,{type:'solved',ticket,result:{plan:repaired(),elapsed:20}})).toBe(next)
    expect(reduce(next,{type:'failed',ticket,error:{message:'late'}})).toBe(next)
    expect(canApprove(next)).toBe(false)
    expect(next.approved).toBe(changed.approved)
  })

  it('checks the base, version, hard rules, metrics and move list again at approval', () => {
    for (const tamper of [
      {prior_plan_id:'other'}, {input_revision:9}, {validation:{hard_violations:1}},
      {metrics:{...repaired().metrics,move_count:1}}, {moved_guests:[]},
      {assignments:{...repaired().assignments, asha:'W1'}}, {status:'UNKNOWN'},
    ]) {
      const state = preview()
      expect(canApprove(state)).toBe(true)
      Object.assign(state.draft!.plan,tamper)
      expect(canApprove(state)).toBe(false)
      expect(reduce(state,{type:'approve',id:'draft-2'})).toBe(state)
      expect(state.approved?.version).toBe(1)
    }
    const state = preview()
    expect(reduce(state,{type:'approve',id:'older'})).toBe(state)
    const approved = reduce(state,{type:'approve',id:'draft-2'})
    expect(approved.approved?.version).toBe(2)
    expect(approved.approved?.event.tables[0].zone).toBe('cold')
    expect(approved.approved?.plan.assignments.asha).toBe('W2')
    expect(approved.draft).toBeUndefined()
    expect(reduce(approved,{type:'approve',id:'draft-2'})).toBe(approved)
  })

  it('drops an initial draft without losing inputs, then restores an approved edit under a new revision', () => {
    const fresh = initialWorkspace()
    const first = reduce({...fresh,draft:{plan:plan(),elapsed:60}},{type:'discard'})
    expect(first.event).toBe(fresh.event)
    expect(first.draft).toBeUndefined()
    const draft = preview()
    const discarded = reduce(draft,{type:'discard'})
    expect(discarded.approved).toBe(draft.approved)
    expect(discarded.event.tables[0].zone).toBe('warm')
    expect(discarded.event.input_revision).toBe(3)
    expect(discarded.edited).toBe(false)
    expect(discarded.draft).toBeUndefined()
    const edited = reduce(draft,{type:'edit',event:draft.event})
    expect(edited.draft).toBeUndefined()
    expect(edited.approved).toBe(draft.approved)
  })

  it('retains the approved version on failure and permits a retry on the same revision', () => {
    const changed = changeZone(approveInitial())
    const ticket = ticketFor(changed, 2)
    const pending = reduce(changed,{type:'begin',ticket})
    const failed = reduce(pending,{type:'failed',ticket,error:{message:'try later'}})
    expect(failed.approved).toBe(changed.approved)
    expect(failed.pending).toBeUndefined()
    expect(failed.error?.message).toBe('try later')
    const retry = reduce(failed,{type:'begin',ticket:ticketFor(failed,3)})
    expect(retry.error).toBeUndefined()
    expect(retry.pending?.revision).toBe(2)
    expect(reduce(retry,{type:'solved',ticket,result:{plan:repaired(),elapsed:20}})).toBe(retry)
  })
})
