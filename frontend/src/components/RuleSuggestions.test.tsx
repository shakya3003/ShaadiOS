// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { sample } from '../samples'
import Rules from './Rules'

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
})
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const input = () => screen.getByRole('textbox', { name: 'Seating instructions' }) as HTMLTextAreaElement
const type = (value: string) => fireEvent.change(input(), { target: { value } })

function open(event = sample(0, 1)) {
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  const change = vi.fn()
  const view = render(<Rules event={event} change={change} />)
  click('Describe rules')
  return { change, fetch, view }
}

it('previews a batch locally and only adds new rules in one confirmed edit', () => {
  const { change, fetch } = open()
  expect(screen.queryByRole('checkbox')).toBeNull()
  type("Seat Asha with Ravi. Keep Meera and Ishan together. Meera aur Ishan ko saath bithao. Rohan needs a warm table.")
  click('Preview rules')
  const review = within(screen.getByRole('dialog', { name: 'Review rules' }))
  expect(review.getByText('Already set')).toBeTruthy()
  expect(review.getByText('Repeated')).toBeTruthy()
  expect(review.getAllByText('New')).toHaveLength(2)
  expect(review.getAllByText('Meera (meera) & Ishan (ishan)')).toHaveLength(2)
  expect(review.getByText('Requires warmth')).toBeTruthy()
  expect(change).not.toHaveBeenCalled()
  click('Add 2 rules')
  expect(change).toHaveBeenCalledTimes(1)
  expect(change.mock.calls[0][0].rules).toEqual([...sample(0, 1).rules,
    { id:'R02', type:'together', guest_ids:['meera','ishan'] },
    { id:'R04', type:'allowed_zone', guest_ids:['rohan'], zone:'warm' },
  ])
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(fetch).not.toHaveBeenCalled()
})

it('returns to the original wording, blocks a conflicting batch and cancels cleanly', () => {
  const { change } = open()
  const text = 'Zara aur Noor ko alag bithao.'
  type(text)
  click('Preview rules')
  click('Back to edit')
  expect(input().value).toBe(text)
  type(text + ' Keep Ravi away from Asha.')
  click('Preview rules')
  expect(screen.getByRole('alert').textContent).toContain('Instruction 2')
  expect(screen.queryByText('Add 1 rule')).toBeNull()
  type(text)
  click('Preview rules')
  click('Cancel')
  expect(change).not.toHaveBeenCalled()
  click('Describe rules')
  expect(input().value).toBe('')
})

it('does not offer to save a preview that only contains existing rules', () => {
  const { change } = open()
  type('Ravi and Asha must sit together.')
  click('Preview rules')
  expect(screen.getByText('Already set')).toBeTruthy()
  expect(screen.queryByText('Add 1 rule')).toBeNull()
  click('Close dialog')
  expect(change).not.toHaveBeenCalled()
})

it('invalidates the review when the event changes', () => {
  const { change, view } = open()
  type('Seat Meera with Ishan')
  click('Preview rules')
  view.rerender(<Rules event={sample(1, 2)} change={change} />)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(change).not.toHaveBeenCalled()
})

it('checks the current guest list again on confirmation', () => {
  const event = structuredClone(sample(0, 1))
  const { change } = open(event)
  type('Keep Meera and Ishan together')
  click('Preview rules')
  event.guests[3].status = 'cancelled'
  click('Add 1 rule')
  expect(screen.getByRole('alert').textContent).toContain('cancelled')
  expect(change).not.toHaveBeenCalled()
})

it.each(['English','Hinglish'])('offers a usable %s example with the current guest list', language => {
  const { change } = open(sample(2, 1))
  click(language + ' example')
  expect(input().value).toContain('Guest ')
  click('Preview rules')
  expect(within(screen.getByRole('dialog')).getAllByText('New')).toHaveLength(3)
  expect(change).not.toHaveBeenCalled()
})

it('keeps the manual route available with no confirmed guests', () => {
  const sampleEvent = structuredClone(sample(1, 1))
  for (const guest of sampleEvent.guests) guest.status = 'cancelled'
  render(<Rules event={sampleEvent} change={vi.fn()} />)
  expect((screen.getByText('Describe rules') as HTMLButtonElement).disabled).toBe(true)
  click('Add rule')
  expect(screen.getByRole('dialog', {name:'Add rule'})).toBeTruthy()
})

function optIn() {
  vi.stubEnv('VITE_BEDROCK_RULES', 'true')
  const result = open()
  fireEvent.click(screen.getByLabelText('Try Amazon Bedrock'))
  type('Have Meera share a table with Ishan.')
  return result
}

it('only sends masked phrases on explicit opt-in and verifies suggestions before confirmation', async () => {
  const { fetch, change } = optIn()
  expect(fetch).not.toHaveBeenCalled()
  fetch.mockResolvedValue({ok:true, json:async () => ({input_revision:1, intents:[{type:'together'}]})})
  click('Preview rules')
  await screen.findByText('Add 1 rule')
  expect(fetch).toHaveBeenCalledTimes(1)
  const [url, request] = fetch.mock.calls[0]
  expect(url).toBe('/api/suggest-rules')
  expect(JSON.parse(request.body)).toEqual({input_revision:1,lines:['have @1 share a table with @2']})
  expect(change).not.toHaveBeenCalled()
  click('Add 1 rule')
  expect(change.mock.calls[0][0].rules[2]).toEqual({id:'R01',type:'together',guest_ids:['meera','ishan']})
  expect(fetch).toHaveBeenCalledTimes(1)
})

it.each([
  undefined, {input_revision:2,intents:[{type:'together'}]},
  {input_revision:1,intents:[{type:'together',guest_ids:['ravi','noor']}]},
  {input_revision:1,intents:[{type:'allowed_zone',zone:'warm'}]},
  {input_revision:1,intents:[{type:'together'}],assignments:{}},
])('rejects an unavailable, stale or unsafe model reply and allows a local retry', async body => {
  const { fetch, change } = optIn()
  fetch.mockResolvedValue({ok:!!body,json:async () => body})
  click('Preview rules')
  await screen.findByRole('alert')
  expect(change).not.toHaveBeenCalled()
  expect(screen.queryByText('Add 1 rule')).toBeNull()
  expect((screen.getByLabelText('Try Amazon Bedrock') as HTMLInputElement).checked).toBe(false)
  type('Place Meera with Ishan.')
  click('Preview rules')
  click('Add 1 rule')
  expect(change).toHaveBeenCalledTimes(1)
  expect(fetch).toHaveBeenCalledTimes(1)
})

it('cancels an in-flight suggestion and ignores a late reply', async () => {
  const { fetch, change } = optIn()
  let release!: (value: unknown) => void
  fetch.mockReturnValue(new Promise(resolve => { release = resolve }))
  click('Preview rules')
  expect(input().disabled).toBe(true)
  click('Cancel')
  expect(fetch.mock.calls[0][1].signal.aborted).toBe(true)
  click('Describe rules')
  await act(async () => release({ok:true, json:async () => ({input_revision:1, intents:[{type:'together'}]})}))
  expect(input().value).toBe('')
  expect(screen.queryByText('Add 1 rule')).toBeNull()
  expect(change).not.toHaveBeenCalled()
})

it('retains long pasted text for editing and keeps phrase help available after an error', () => {
  const { change } = open()
  const long = 'Seat Meera with Ishan. '.repeat(23)
  type(long)
  expect(input().value).toBe(long)
  expect(screen.getByRole('alert').textContent).toContain('500')
  expect((screen.getByText('Preview rules') as HTMLButtonElement).disabled).toBe(true)
  type('Seat Meera at W2.')
  click('Preview rules')
  expect(screen.getByRole('alert').textContent).toContain('Instruction 1')
  fireEvent.click(screen.getByText('See example phrases'))
  expect(screen.getByText(/saath bithao/)).toBeTruthy()
  expect(input().value).toBe('Seat Meera at W2.')
  expect(change).not.toHaveBeenCalled()
})
