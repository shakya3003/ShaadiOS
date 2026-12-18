import { expect, it } from 'vitest'
import { sample, samples, withLateGuests } from './samples'

it('restores the complete seeded hall and dependent rules without replacing custom edits', () => {
  const index = samples.findIndex(s => s.name === 'Late RSVPs')
  const partial = structuredClone(sample(index, 6))
  const ids = new Set(partial.guests.map(g => g.id))
  expect(ids.size).toBe(392)
  expect(partial.rules.every(r => r.guest_ids.every(id => ids.has(id)))).toBe(true)
  const full = sample(2, 6)
  expect(partial.rules.length + 2).toBe(full.rules.length)
  expect(withLateGuests(index, partial)).toEqual(full)
  expect(partial.guests).toHaveLength(392)
  partial.guests[0].display_name = 'Updated'
  expect(withLateGuests(index, partial)).toBeUndefined()
  expect(withLateGuests(2, full)).toBeUndefined()
  expect(sample(4, 1).tables).toHaveLength(5)
  expect(sample(5, 1).guests).toHaveLength(100)
})
