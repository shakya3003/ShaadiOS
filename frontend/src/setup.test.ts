import { expect, it } from 'vitest'
import { sample } from './samples'
import { nextIds, ruleError, tableError } from './setup'
import type { Rule } from './domain'

const { guests, tables, rules } = sample(0, 1)
it('checks integer capacities, accessible slots and immutable IDs', () => {
  for (const capacity of [-2, 0, 1.4, NaN, Infinity]) expect(tableError({ ...tables[0], capacity })).toBeTruthy()
  for (const accessible_slots of [-1, 11, 0.5]) expect(tableError({ ...tables[0], accessible_slots })).toBeTruthy()
  expect(tableError({ ...tables[0], accessible_slots: 10 })).toBeUndefined()
  expect(nextIds('T', ['T01', 'T03','X'], 3)).toEqual(['T02','T04','T05'])
})

it('rejects missing references, self-pairs, contradictory pairs in either order, and conflicting required zones', () => {
  function check(rule: Rule) { return ruleError(guests, [...rules,rule]) }
  expect(check({id:'x',type:'together',guest_ids:['asha','missing']})).toContain('from the list')
  expect(check({id:'x',type:'together',guest_ids:['asha','asha']})).toContain('different')
  expect(check({id:'x',type:'separate',guest_ids:['ravi','asha']})).toContain('both')
  expect(check({id:'x',type:'together',guest_ids:['ravi','asha']})).toContain('already')
  expect(check({id:'x',type:'allowed_zone',guest_ids:['asha'],zone:'cold'})).toContain('one zone')
  expect(check({id:'x',type:'allowed_zone',guest_ids:['ravi'],zone:'warm'})).toBeUndefined()
  expect(ruleError(guests,rules)).toBeUndefined()
})
