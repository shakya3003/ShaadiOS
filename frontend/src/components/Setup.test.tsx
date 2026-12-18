// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { sample } from '../samples'
import Venue from './Venue'
import Rules from './Rules'

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
})
afterEach(cleanup)
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const field = (label: string, value: string) => fireEvent.change(within(screen.getByRole('dialog')).getByLabelText(label), { target: {value} })

it('edits the zone separately from a closure and preserves IDs', () => {
  const event = sample(0, 1)
  const change = vi.fn()
  render(<Venue event={event} change={change} />)
  click('Edit table W1')
  field('Accessible slots','11')
  click('Save table')
  expect(screen.getByRole('alert').textContent).toContain('capacity')
  expect(change).not.toHaveBeenCalled()
  field('Accessible slots','1')
  field('Table zone','cold')
  click('Save table')
  expect(change.mock.calls[0][0].tables[0]).toEqual({...event.tables[0],zone:'cold'})
  click('Edit table N2')
  fireEvent.click(screen.getByLabelText('Open for seating'))
  click('Save table')
  expect(change.mock.calls[1][0].tables[3]).toEqual({...event.tables[3],available:false})
})

it('adds generated tables without reusing approved IDs and removes only the selected table', () => {
  const event = sample(0, 1)
  const change = vi.fn()
  render(<Venue event={event} change={change} reserved={['T01']} />)
  click('Generate tables')
  field('Table count','2')
  field('Seats per table','8')
  field('Accessible slots','2')
  click('Add tables')
  expect(change.mock.calls[0][0].tables.slice(-2)).toEqual(['T02','T03'].map(id => ({
    id, zone:'neutral', available:true, capacity:8, accessible_slots:2,
  })))
  click('Remove table W2')
  click('Remove table')
  expect(change.mock.calls[1][0].tables).toEqual(event.tables.filter(t => t.id !== 'W2'))
})

it('reports conflicts, allows an intentional edit, and removes only the chosen rule', () => {
  const event = sample(0, 1)
  const change = vi.fn()
  render(<Rules event={event} change={change} />)
  click('Add rule')
  field('Rule type','separate')
  field('First guest','ravi')
  field('Second guest','asha')
  click('Save rule')
  expect(screen.getByRole('alert').textContent).toContain('both')
  expect(change).not.toHaveBeenCalled()
  field('Second guest','noor')
  click('Save rule')
  expect(change.mock.calls[0][0].rules[2]).toMatchObject({type:'separate',guest_ids:['ravi','noor']})
  click('Edit rule r1')
  field('Required zone', 'cold')
  click('Save rule')
  expect(change.mock.calls[1][0].rules[0]).toEqual({...event.rules[0], zone:'cold'})
  click('Remove rule r2')
  click('Remove rule')
  expect(change.mock.calls[2][0].rules).toEqual([event.rules[0]])
})
