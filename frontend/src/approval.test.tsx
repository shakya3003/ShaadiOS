// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import App from './App'
import { plan, repaired } from './testPlans'

const reply = (body: unknown, status = 200) => ({
  ok: status === 200, status, json: async () => body,
})
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const click = (name: string | RegExp) => fireEvent.click(button(name))

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.open = false }
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

async function approvedHall() {
  const fetch = vi.fn().mockResolvedValueOnce(reply({ status: 'ok' }))
    .mockResolvedValueOnce(reply(plan()))
  vi.stubGlobal('fetch', fetch)
  render(<App />)
  await screen.findByText('API connected')
  click('Generate plan')
  await screen.findByText('Approve plan')
  click('Approve plan')
  expect(screen.getByLabelText('Plan overview').textContent).toContain('Approved v1')
  fireEvent.change(screen.getByLabelText('Find a guest'), { target: { value: 'Asha' } })
  click('Asha · Table W1')
  expect(within(screen.getByLabelText('Table details')).getByText('Asha')).toBeTruthy()
  return fetch
}

function editZone(zone: string) {
  click('Venue')
  click('Edit table W1')
  fireEvent.change(screen.getByLabelText('Table zone'), { target: { value: zone } })
  click('Save table')
  click('Return to plan')
}

function checkOriginal() {
  expect(button(/^Table W1 · warm · 10 of 10/)).toBeTruthy()
  expect(screen.getByLabelText('Plan overview').textContent).toContain('Approved v1')
  expect(screen.getByText('Warmth met').textContent).toContain('17 / 17')
}

it('ignores a valid delayed plan after a second edit even if the transport ignores cancellation', async () => {
  const fetch = await approvedHall()
  editZone('cold')
  checkOriginal()
  let release!: (value: ReturnType<typeof reply>) => void
  fetch.mockReturnValueOnce(new Promise(resolve => { release = resolve }))
  click('Preview repair')
  expect((button('Finding seats…') as HTMLButtonElement).disabled).toBe(true)
  fireEvent.click(button('Finding seats…'))
  expect(fetch).toHaveBeenCalledTimes(3)
  const request = fetch.mock.calls[2][1]
  expect(JSON.parse(request.body)).toMatchObject({
    prior_plan_id:'draft-1', previous_assignments:plan().assignments, input_revision:2,
  })
  expect(JSON.parse(request.body).tables[0].zone).toBe('cold')
  checkOriginal()
  editZone('neutral')
  expect(request.signal.aborted).toBe(true)
  await act(async () => release(reply(repaired())))
  expect(screen.queryByText('Approve repair')).toBeNull()
  expect(screen.queryByRole('alert')).toBeNull()
  checkOriginal()
  click('Discard changes')
  checkOriginal()
  click('Venue')
  click('Edit table W1')
  expect((screen.getByLabelText('Table zone') as HTMLSelectElement).value).toBe('warm')
})

it('retains the chart through rate limits, retry and review until explicit approval', async () => {
  const fetch = await approvedHall()
  editZone('cold')
  fetch.mockResolvedValueOnce(reply({},429)).mockResolvedValueOnce(reply(repaired()))
  click('Preview repair')
  await screen.findByRole('alert')
  checkOriginal()
  click('Try again')
  await screen.findByText('Approve repair')
  checkOriginal()
  expect(screen.getByText(/4 move · 36 stay/)).toBeTruthy()
  click('Approve repair')
  expect(screen.getByLabelText('Plan overview').textContent).toContain('Approved v2')
  expect(screen.getByText('Warmth met').textContent).toContain('8 / 17')
  expect(button(/^Table W1 · cold/)).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Find a guest'),{target:{value:'Asha'}})
  expect(button('Asha · Table W2')).toBeTruthy()
})
