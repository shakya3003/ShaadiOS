// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import App from './App'
import { sample } from './samples'
import { initialPlan, plan } from './testPlans'

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.unstubAllGlobals()
})

const response = (data: unknown, status = 200) => ({ ok: status === 200, status, json: async () => data })
const health = response({ status: 'ok' })

it('generates from fresh data, then finds a guest at the assigned table', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(health).mockResolvedValueOnce(response(plan()))
  vi.stubGlobal('fetch', fetch)
  render(<App />)
  await screen.findByText('API connected')
  expect(fetch).toHaveBeenCalledWith('/api/health', expect.any(Object))
  expect(screen.getAllByRole('button', { name: /^Table / })).toHaveLength(4)
  fireEvent.click(screen.getByRole('button', { name: 'Generate plan' }))
  await screen.findByText('Optimal plan')
  expect(fetch.mock.calls[1][0]).toBe('/api/optimize')
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual(sample(0, 1))
  expect(screen.getByText('Hard violations').textContent).toContain('0')
  const input = screen.getByRole('textbox', { name: 'Find a guest' })
  fireEvent.change(input, { target: { value: ' ASHA ' } })
  fireEvent.click(screen.getByRole('button', { name: 'Asha · Table W1' }))
  expect(within(screen.getByLabelText('Table details')).getByText('Asha')).toBeTruthy()
  fireEvent.change(input, { target: { value: 'nobody' } })
  expect(screen.getByRole('status').textContent).toContain('No guest matches')
  fireEvent.click(screen.getByRole('button', { name: 'Clear search' }))
  expect(screen.getAllByRole('button', { name: /^Table / })).toHaveLength(4)
})

it('keeps the sample available offline and retries the health check', async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce(health))
  render(<App />)
  await screen.findByText('API offline')
  fireEvent.click(screen.getByRole('button', {name: 'Guest list'}))
  expect(screen.getByText('Asha')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: /Check connection/ }))
  await screen.findByText('API connected')
})

it.each([
  [response(initialPlan()), 'failed verification'],
  [response({ ...plan(), input_revision: 99 }), 'event changed'],
  [response({ ...plan(), status: 'UNKNOWN' }), 'Time ran out'],
  [response({ input_revision: 1, status: 'INFEASIBLE', message: 'Missing seats.' }), 'Missing seats'],
  [response({}, 429), 'Wait a few seconds'],
  [response({ field: 'rules.0', error: 'Invalid rule.' }, 422), 'Invalid rule'],
  [response({}, 500), 'could not verify'],
])('rejects unsuccessful or inconsistent responses %#', async (value, expected) => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(health).mockResolvedValueOnce(value))
  render(<App />)
  fireEvent.click(screen.getByRole('button', { name: 'Generate plan' }))
  expect((await screen.findByRole('alert')).textContent).toContain(expected)
  expect(screen.queryByText('Optimal plan')).toBeNull()
})

it('keeps the table order during search and distinguishes accessible seating from missed warmth', async () => {
  const value = plan()
  value.assignments.meera = 'N1'
  value.assignments.maya = 'W1'
  value.status = 'FEASIBLE'
  value.metrics = { ...value.metrics, warm_met: 16, missed_warm: 1, preference_penalty: 2 }
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(health).mockResolvedValueOnce(response(value)))
  render(<App />)
  const tables = () => screen.getAllByRole('button', {name:/^Table /}).map(el => el.getAttribute('aria-label')?.split(' · ')[0])
  const order = tables()
  fireEvent.click(screen.getByRole('button', {name:'Generate plan'}))
  await screen.findByText('Feasible plan')
  expect(screen.queryByText('Optimal plan')).toBeNull()
  expect(screen.getByText('Accessible slots used').textContent).toContain('2 / 2')
  expect(screen.getByText('Missed warmth').textContent).toContain('1')
  expect(screen.getByText('Family splits').textContent).toContain('0')
  expect(screen.getByRole('button', {name:/Table W1 · warm · 10 of 10 seats · 1 of 1 accessible/})).toBeTruthy()
  fireEvent.change(screen.getByLabelText('Find a guest'), {target:{value:'meera'}})
  expect(tables()).toEqual(order)
  fireEvent.click(screen.getByText('Meera · Table N1'))
  const details = within(screen.getByLabelText('Table details'))
  expect(details.getByText('Missed warmth').parentElement?.textContent).toContain('Meera')
  expect(tables()).toEqual(order)
})
