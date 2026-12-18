// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { sample } from '../samples'
import Guests from './Guests'

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
})
afterEach(cleanup)

it('keeps the stable ID, updates flags and group, and preserves rules for cancellations', () => {
  const event = sample(0, 1)
  const change = vi.fn()
  render(<Guests event={event} change={change} />)
  fireEvent.click(screen.getByRole('button', { name: 'Edit Asha (asha)' }))
  expect((screen.getByLabelText('Guest ID') as HTMLInputElement).readOnly).toBe(true)
  fireEvent.change(screen.getByLabelText('Group ID'), {target:{value:'Family'}})
  fireEvent.change(screen.getByLabelText('RSVP'), {target:{value:'cancelled'}})
  fireEvent.click(screen.getByLabelText('Prefers warmth'))
  fireEvent.click(screen.getByText('Save guest'))
  const updated = change.mock.calls[0][0]
  expect(updated.guests[0]).toMatchObject({id:'asha', group_id:'Family', prefers_warm:true, requires_accessible:true, status:'cancelled'})
  expect(updated.rules).toEqual(event.rules)
  expect(event.guests[0].status).toBe('confirmed')
})

it('blocks duplicate IDs, adds a guest and requires explicit removal of linked rules', () => {
  const event = sample(0, 1)
  const change = vi.fn()
  render(<Guests event={event} change={change} />)
  fireEvent.click(screen.getByText('Add guest'))
  const dialog = within(screen.getByRole('dialog'))
  fireEvent.change(dialog.getByLabelText('Display name'), {target:{value:'Guest X'}})
  const id = dialog.getByLabelText('Guest ID')
  fireEvent.change(id, {target:{value:'asha'}})
  fireEvent.click(dialog.getByRole('button', {name: 'Add guest'}))
  expect(dialog.getByRole('alert').textContent).toContain('already')
  expect(change).not.toHaveBeenCalled()
  fireEvent.change(id, {target:{value:'X'}})
  fireEvent.click(dialog.getByRole('button', {name: 'Add guest'}))
  expect(change.mock.calls[0][0].guests).toHaveLength(41)
  fireEvent.click(screen.getByRole('button', { name: 'Remove Asha (asha)' }))
  expect(screen.getByRole('dialog').textContent).toContain('2 linked rules')
  fireEvent.click(screen.getByText('Remove guest'))
  expect(change.mock.calls[1][0].rules).toEqual([])
  expect(change.mock.calls[1][0].guests).toHaveLength(39)
})

it('previews CSV errors and rule loss before replacing any rows', async () => {
  const change = vi.fn()
  render(<Guests event={sample(0, 1)} change={change} />)
  fireEvent.click(screen.getByText('Import CSV'))
  const choose = (data: string) => fireEvent.change(screen.getByLabelText('CSV file'), {
    target: {files:[{size:data.length, text:async () => data}]},
  })
  choose('id,display_name,status\nX,Guest,waiting')
  expect((await screen.findByRole('alert')).textContent).toContain('Row 2')
  expect(change).not.toHaveBeenCalled()
  choose('id,display_name\nX,Guest')
  await screen.findByText(/guests ready/)
  fireEvent.change(screen.getByLabelText('Import mode'), { target: {value:'replace'} })
  expect(screen.getByRole('dialog').textContent).toContain('2 rules will be removed')
  fireEvent.click(screen.getByText('Replace guests'))
  expect(change.mock.calls[0][0].rules).toHaveLength(0)
  expect(change.mock.calls[0][0].guests).toHaveLength(1)
})
