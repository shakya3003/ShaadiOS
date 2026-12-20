import heater from '../../fixtures/heater-40.json'
import small from '../../fixtures/eight-guests.json'
import full from '../../fixtures/guests-400.json'
import medium from '../../fixtures/guests-100.json'
import heldBack from '../../fixtures/late-ids.json'
import type { SeatingEvent } from './domain'

const late = new Set(heldBack)
const early = {
  ...full,
  guests: full.guests.filter(g => !late.has(g.id)),
  rules: full.rules.filter(r => !r.guest_ids.some(id => late.has(id))),
}
const spare = { ...heater, tables: [...heater.tables, { ...heater.tables[3], id: 'N3' }] }

export const samples = [
  { name: 'Winter reception', data: heater },
  { name: 'Family dinner', data: small },
  { name: 'Grand celebration', data: full },
  { name: 'Late RSVPs', data: early },
  { name: 'Hall with spare seats', data: spare },
  { name: 'Family gathering', data: medium },
]

export function sample(index: number, revision: number): SeatingEvent {
  // The closure fixture also has historical assignments. No sample starts approved.
  const { guests, tables, rules } = samples[index].data
  return { guests, tables, rules, input_revision: revision } as SeatingEvent
}

// Offer the demo edit only on the exact 392-person fixture. Never overwrite custom inputs.
export function withLateGuests(index: number | 'custom', event: SeatingEvent) {
  if (index === 'custom' || samples[index].data !== early || JSON.stringify(event) !== JSON.stringify(sample(index, event.input_revision))) return
  return { ...event, guests: full.guests, rules: full.rules } as SeatingEvent
}
