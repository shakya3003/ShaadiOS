import { expect, it } from 'vitest'
import { heaterBound } from './heater'
import { sample } from './samples'
import { plan } from './testPlans'
import type { Snapshot } from './workspace'

function hall() {
  const approved: Snapshot = { event: structuredClone(sample(0, 1)), plan: plan(), elapsed: 18, version: 1 }
  const event = structuredClone(approved.event)
  event.input_revision++
  event.tables[0].zone = 'cold'
  return { approved, event }
}

it('counts only occupants bound by the zone and active required companions', () => {
  const { approved, event } = hall()
  const bound = heaterBound(approved, event)!
  expect(bound.table).toBe('W1')
  expect(bound.minimum).toBe(4)
  expect(bound.required.map(g => g.id)).toEqual(['asha'])
  expect(bound.companions.map(g => g.id)).toEqual(['ravi'])
  event.tables[0].zone = 'warm'
  event.tables[1].zone = 'cold'
  expect(heaterBound(approved, event)).toBeUndefined()
})

it('follows cyclic pairs once, ignores cancelled links and excludes family and warmth preferences', () => {
  const { approved, event } = hall()
  for (const e of [approved.event, event]) {
    e.guests.push({ id:'absent', display_name:'Absent', status:'cancelled' })
    e.guests.find(g => g.id === 'asha')!.group_id = 'one'
    e.guests.find(g => g.id === 'tara')!.group_id = 'one'
    e.rules.unshift(
      { id:'r3', type:'together', guest_ids:['meera','ravi'] },
      { id:'r4', type:'together', guest_ids:['meera','ishan'] },
      { id:'r5', type:'together', guest_ids:['ishan','ravi'] },
      { id:'r6', type:'together', guest_ids:['meera','absent'] },
      { id:'r7', type:'together', guest_ids:['absent','tara'] },
    )
  }
  const result = heaterBound(approved, event)!
  expect(result.minimum).toBe(8)
  expect(result.companions.map(g => g.id)).toEqual(['ravi','meera','ishan'])
  expect(approved.event.tables[0].zone).toBe('warm')
})

it('hides the explanation for spare seats, cancellations, unrelated edits or an invalid approval', () => {
  const cases: ((v: ReturnType<typeof hall>) => void)[] = [
    ({ event }) => { event.guests.find(g => g.id === 'anika')!.status = 'cancelled' },
    ({ event }) => { event.guests[0].display_name = 'Changed' },
    ({ event }) => { event.rules.pop() },
    ({ event }) => { event.tables[0].available = false },
    ({ event }) => { event.tables[0].zone = 'neutral' },
    ({ event }) => { event.tables[1].zone = 'cold' },
    ({ event }) => { event.tables[2].accessible_slots++ },
    ({ event }) => { event.tables[2].capacity++ },
    ({ event }) => { event.tables.pop() },
    ({ approved, event }) => { approved.event.tables[2].capacity++; event.tables[2].capacity++ },
    ({ approved }) => { approved.plan.metrics.warm_met-- },
    ({ approved }) => { approved.plan.assignments.asha = 'N1' },
  ]
  for (const mutate of cases) {
    const state = hall()
    mutate(state)
    expect(heaterBound(state.approved, state.event)).toBeUndefined()
  }
})
