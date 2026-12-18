import { expect, it } from 'vitest'
import { guestHeader, parseGuests } from './csv'
import { sample } from './samples'

it('reads UTF-8, mixed row ends, commas, escaped quotes, embedded lines and boolean flags', () => {
  const result = parseGuests('\ufeff' + guestHeader + '\r\n001,"Lee, ""J""",group,confirmed,true,No\n002,"एक\nदो",,cancelled,0,1\r')
  expect(result.errors).toEqual([])
  expect(result.guests).toEqual([
    { id: '001', display_name: 'Lee, "J"', group_id: 'group', status: 'confirmed', requires_accessible: true, prefers_warm: false },
    { id: '002', display_name: 'एक\nदो', group_id: null, status: 'cancelled', requires_accessible: false, prefers_warm: true },
  ])
  expect(parseGuests('display_name,id\nGuest,A').guests[0].status).toBe('confirmed')
})

it.each([
  ['id,name\nA,A', 'Row 1'],
  ['id,display_name,guest_id\nA,A,B', 'Row 1'],
  ['id,display_name,gender\nA,A,b', 'Row 1'],
  ['id,display_name\nA', 'Row 2'],
  ['id,display_name\n,"x"', 'Row 2'],
  ['id,display_name\nA,  ', 'Row 2'],
  ['id,display_name\nA,"a\nb"\nA,B', 'Row 4 · Duplicate'],
  ['id,display_name\nA,"missing', 'Row 2'],
  ['id,display_name\nA,"foo"bar', 'Row 2'],
  ['id,display_name\nA,say"hello', 'Row 2'],
  ['id,display_name,status\nA,A,pending', 'Row 2 · Status'],
  ['id,display_name,prefers_warm\nA,A,possibly', 'Row 2 · Use'],
])('rejects a malformed import atomically %#', (csv, expected) => {
  const parsed = parseGuests(csv)
  expect(parsed.guests).toEqual([])
  expect(parsed.errors.join()).toContain(expected)
})

it('checks duplicates and the combined confirmed limit against existing guests', () => {
  const existing = sample(2, 1).guests
  const csv = 'guest_id,display_name,status\n'
  expect(parseGuests(csv + 'G001,New,cancelled', existing).errors[0]).toContain('Duplicate')
  expect(parseGuests(csv + 'new,New,confirmed', existing).errors[0]).toContain('400')
  expect(parseGuests(csv + 'new,New,cancelled', existing).errors).toEqual([])
})
