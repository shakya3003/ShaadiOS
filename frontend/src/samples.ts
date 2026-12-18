import heater from '../../fixtures/heater-40.json'
import small from '../../fixtures/eight-guests.json'
import full from '../../fixtures/guests-400.json'
import type { SeatingEvent } from './domain'

export const samples = [
  { name: 'Winter reception', data: heater },
  { name: 'Family dinner', data: small },
  { name: 'Grand celebration', data: full },
]

export function sample(index: number, revision: number): SeatingEvent {
  // The closure fixture also has historical assignments. No sample starts approved.
  const { guests, tables, rules } = samples[index].data
  return { guests, tables, rules, input_revision: revision } as SeatingEvent
}
