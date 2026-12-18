import { expect, it } from 'vitest'
import eight from '../../fixtures/eight-guests.json'
import { changes } from './changes'
import { sample } from './samples'
import { freshPlan, plan } from './testPlans'

it('diffs a closure, a late RSVP and a cancellation using stable IDs, independent of names and order', () => {
  const before = { event: sample(1, 1), assignments: eight.previous_assignments }
  const event = structuredClone(before.event)
  event.tables[2].available = false
  event.guests.find(g => g.id === 'H')!.status = 'cancelled'
  event.guests.find(g => g.id === 'G')!.display_name = 'New alias'
  event.guests.push({ id:'__proto__', display_name:'Hari', status:'confirmed' })
  event.guests.reverse()
  const assignments: Record<string,string> = { ...before.assignments, G:'N', ['__proto__']:'N' }
  delete assignments.H
  const diff = changes(before, { event, assignments })
  expect(diff.moved).toMatchObject([{ guest:{id:'G',display_name:'New alias'}, from:'K', to:'N' }])
  expect(diff.affected).toEqual(new Set(['K','N']))
  expect(diff.arrivals).toMatchObject([{ guest:{id:'__proto__'}, to:'N' }])
  expect(diff.cancellations).toMatchObject([{ guest:{id:'H'}, from:'K' }])
  expect(diff.stayed).toBe(6)
  expect(before.assignments.G).toBe('K')
})

it('recomputes the fresh displacement and comfort loss using the correct zones for each plan', () => {
  const before = { event: sample(0, 1), assignments: plan().assignments }
  const event = structuredClone(before.event)
  event.tables[0].zone = 'cold'
  const after = { event, assignments: freshPlan().assignments }
  const diff = changes(before, after)
  expect(diff.moved).toHaveLength(4)
  expect(diff.stayed).toBe(36)
  expect(diff.lost).toHaveLength(9)
  expect(diff.lost.some(g => g.id === 'meera')).toBe(true)
  expect(diff.moved.some(row => row.guest.id === 'meera')).toBe(false)
  expect(changes(after, before).gained).toEqual(diff.lost)
})

it('recognizes a preference-only change even when nobody moves', () => {
  const before = { event: sample(1, 1), assignments: eight.previous_assignments }
  const after = structuredClone(before)
  after.event.guests.find(g => g.id === 'F')!.prefers_warm = true
  const diff = changes(before, after)
  expect(diff.missed.map(g => g.id)).toEqual(['F','H'])
  expect(diff.moved).toHaveLength(0)
  expect(diff.stayed).toBe(8)
  expect(diff.affected.size).toBe(0)
})
