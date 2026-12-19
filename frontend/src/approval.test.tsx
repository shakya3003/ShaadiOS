// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import App from './App'
import { storageKey } from './storage'
import { freshPlan, plan, repaired } from './testPlans'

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
  vi.restoreAllMocks()
  localStorage.clear()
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
  expect(within(screen.getByLabelText('Plan overview')).getByText('Warmth met').textContent).toContain('17 / 17')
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

async function review() {
  const fetch = await approvedHall()
  editZone('cold')
  fetch.mockResolvedValueOnce(reply(repaired()))
  click('Preview repair')
  await screen.findByText('Review repair')
  return fetch
}

it('compares the same event without hints and approves the repair alone', async () => {
  const fetch = await review()
  const fresh = freshPlan()
  // Swapping two unrestrained guests affects the fresh count, regardless of the API's zero.
  Object.assign(fresh.assignments, { maya:'N2', anil:'N1' })
  fetch.mockResolvedValueOnce(reply(fresh))
  expect(document.querySelectorAll('[data-affected]')).toHaveLength(2)
  expect(screen.getByText(/Lost warmth/).textContent).toContain('9')
  expect(screen.getByText('Table W1 · cold · 10 / 10')).toBeTruthy()
  click('Compare fresh plan')
  await screen.findByText(/Repair moves 2 fewer guests/)
  const repairBody = JSON.parse(fetch.mock.calls[2][1].body)
  delete repairBody.prior_plan_id
  delete repairBody.previous_assignments
  expect(JSON.parse(fetch.mock.calls[3][1].body)).toEqual(repairBody)
  expect(screen.getByRole('row', {name: /Moves/}).textContent).toBe('Moves—46')
  checkOriginal()
  click('Approve repair')
  expect(screen.queryByLabelText('Review repair')).toBeNull()
  fireEvent.change(screen.getByLabelText('Find a guest'), {target:{value:'Maya'}})
  expect(button('Maya · Table N1')).toBeTruthy()
})

it('keeps a verified repair after a comparison timeout, rejects a bad reply and reports a tie on retry', async () => {
  const fetch = await review()
  fetch.mockResolvedValueOnce(reply({ status:'UNKNOWN', input_revision:2 }))
    .mockResolvedValueOnce(reply(repaired())).mockResolvedValueOnce(reply(freshPlan()))
  click('Compare fresh plan')
  expect((await screen.findByRole('alert')).textContent).toContain('Time ran out')
  expect((button('Approve repair') as HTMLButtonElement).disabled).toBe(false)
  expect(screen.queryByText('Fresh')).toBeNull()
  click('Retry comparison')
  expect((await screen.findByRole('alert')).textContent).toContain('failed verification')
  click('Retry comparison')
  await screen.findByText(/Both plans move 4 guests/)
  checkOriginal()
  click('Discard changes')
  expect(screen.queryByLabelText('Review repair')).toBeNull()
  checkOriginal()
})

it('drops a comparison released after discard even if the transport ignores cancellation', async () => {
  const fetch = await review()
  let release!: (value: ReturnType<typeof reply>) => void
  fetch.mockReturnValueOnce(new Promise(resolve => { release = resolve }))
  click('Compare fresh plan')
  expect((button('Approve repair') as HTMLButtonElement).disabled).toBe(true)
  expect((button('Comparing…') as HTMLButtonElement).disabled).toBe(true)
  click('Discard changes')
  expect(fetch.mock.calls[3][1].signal.aborted).toBe(true)
  await act(async () => release(reply(freshPlan())))
  checkOriginal()
  expect(screen.queryByText('Approve repair')).toBeNull()
  expect(screen.queryByText('Fresh')).toBeNull()
})

it('reports a comparison loss without calling a feasible repair optimal', async () => {
  const fetch = await approvedHall()
  editZone('cold')
  const draft = repaired()
  draft.status = 'FEASIBLE'
  Object.assign(draft.assignments, { maya:'N2', anil:'N1' })
  draft.metrics = { ...draft.metrics, move_count:6, unchanged_count:34, affected_tables:['W1','W2','N1','N2'] }
  draft.moved_guests.push(
    { guest_id:'maya', old_table_id:'N1', new_table_id:'N2' },
    { guest_id:'anil', old_table_id:'N2', new_table_id:'N1' },
  )
  fetch.mockResolvedValueOnce(reply(draft)).mockResolvedValueOnce(reply(freshPlan()))
  click('Preview repair')
  await screen.findByText('Compare fresh plan')
  click('Compare fresh plan')
  await screen.findByText(/Repair moves 2 more guests/)
  expect(screen.getByRole('row', {name:/Solver status/}).textContent).toBe('Solver statusOptimalFeasibleOptimal')
  checkOriginal()
})

it('changes only the heater zone and shows just approved departure groups to ushers', async () => {
  const fetch = await approvedHall()
  expect(screen.queryByText('Usher list')).toBeNull()
  click('Heater failed')
  fetch.mockResolvedValueOnce(reply({ ...repaired(), status:'FEASIBLE' }))
  click('Preview repair')
  await screen.findByText('Review repair')
  const base = JSON.parse(fetch.mock.calls[1][1].body)
  base.tables[0].zone = 'cold'
  expect(JSON.parse(fetch.mock.calls[2][1].body)).toEqual({
    ...base, input_revision:2, prior_plan_id:'draft-1', previous_assignments:plan().assignments,
  })
  const proof = screen.getByLabelText('Minimum moves')
  expect(proof.textContent).toContain('At least 4 moves · Minimum reached')
  expect(proof.textContent).toContain('Asha must leave W1')
  expect(proof.textContent).toContain('Ravi must go with them')
  expect(screen.getByRole('row',{name:/Solver status/}).textContent).toContain('Feasible')
  expect(screen.queryByText('Usher list')).toBeNull()
  click('Approve repair')
  click('Usher list')
  const checkList = () => {
    expect(screen.getByText('Approved v2')).toBeTruthy()
    const from1 = screen.getByLabelText('From table W1')
    const from2 = screen.getByLabelText('From table W2')
    expect(from1.textContent).toContain('AshaTable W2')
    expect(from1.textContent).toContain('RaviTable W2')
    expect(from2.textContent).toContain('NoorTable W1')
    expect(from2.textContent).toContain('AnikaTable W1')
    expect(document.body.textContent).not.toMatch(/accessible|warm|rule|score|violation|penalty|preference|feasible|optimal|Meera/i)
  }
  checkList()
  fetch.mockResolvedValueOnce(reply({status:'ok'}))
  click('Back to plan')
  await screen.findByText('API connected')
  click('Guests')
  click('Edit Asha (asha)')
  fireEvent.change(screen.getByLabelText('Display name'), {target:{value:'New alias'}})
  click('Save guest')
  click('Return to plan')
  fetch.mockResolvedValueOnce(reply({},500))
  click('Preview repair')
  await screen.findByRole('alert')
  click('Usher list')
  checkList()
  expect(screen.queryByText('New alias')).toBeNull()
})

it('never forwards draft aliases to ushers and hides the list after a zero-move approval', async () => {
  const fetch = await review()
  click('Approve repair')
  click('Guests')
  click('Edit Asha (asha)')
  fireEvent.change(screen.getByLabelText('Display name'), { target:{ value:'Renamed guest' } })
  click('Save guest')
  click('Return to plan')
  const next = repaired()
  next.input_revision++
  next.prior_plan_id = next.plan_id
  next.plan_id = 'draft-3'
  next.metrics = { ...next.metrics, move_count:0, unchanged_count:40, affected_tables:[] }
  next.moved_guests = []
  fetch.mockResolvedValueOnce(reply(next)).mockResolvedValueOnce(reply({ ...freshPlan(), input_revision:3 }))
    .mockResolvedValueOnce(reply({status:'ok'}))
  click('Preview repair')
  await screen.findByText('Compare fresh plan')
  click('Compare fresh plan')
  await screen.findByText(/Both plans move 0 guests/)
  click('Usher list')
  expect(screen.getByText('Approved v2')).toBeTruthy()
  expect(screen.getByText('Asha')).toBeTruthy()
  expect(screen.queryByText('Renamed guest')).toBeNull()
  click('Back to plan')
  click('Approve repair')
  expect(screen.getByLabelText('Plan overview').textContent).toContain('Approved v3')
  expect(screen.queryByText('Usher list')).toBeNull()
})

it('restores edits and the original chart after a refresh, then clears only the event on confirmed reset', async () => {
  const fetch = await review()
  expect(button('Export v1 CSV')).toBeTruthy()
  cleanup()
  fetch.mockResolvedValueOnce(reply({status:'ok'}))
  render(<App />)
  await screen.findByText('API connected')
  checkOriginal()
  expect(screen.queryByText('Approve repair')).toBeNull()
  expect(button('Preview repair')).toBeTruthy()
  click('Venue')
  click('Edit table W1')
  expect((screen.getByLabelText('Table zone') as HTMLSelectElement).value).toBe('cold')
  click('Cancel')
  localStorage.setItem('other', 'keep')
  click('Reset event')
  click('Keep event')
  expect(localStorage.getItem(storageKey)).toBeTruthy()
  click('Reset event')
  click('Clear event')
  expect(localStorage.getItem(storageKey)).toBeNull()
  expect(localStorage.getItem('other')).toBe('keep')
  expect(button('Generate plan')).toBeTruthy()
  expect(screen.queryByText('Export v1 CSV')).toBeNull()
})

it('warns on an unsuccessful save and retains the prior approval and export', async () => {
  await approvedHall()
  const original = localStorage.getItem(storageKey)
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('full') })
  click('Heater failed')
  expect((await screen.findByRole('alert')).textContent).toContain('Could not save')
  checkOriginal()
  expect(localStorage.getItem(storageKey)).toBe(original)
  expect(button('Export v1 CSV')).toBeTruthy()
})

it('keeps an older tab from overwriting an event changed elsewhere', async () => {
  await approvedHall()
  localStorage.removeItem(storageKey)
  click('Heater failed')
  expect((await screen.findByRole('alert')).textContent).toContain('Another tab')
  expect(localStorage.getItem(storageKey)).toBeNull()
  checkOriginal()
})

it.each([
  ['UNKNOWN', 'Time ran out'],
  ['INFEASIBLE', 'Open tables are short by 10 seats'],
])('keeps the approved chart and export when AWS reports %s', async (status, message) => {
  const fetch = await approvedHall()
  click('Heater failed')
  fetch.mockResolvedValueOnce(reply({ status, input_revision:2, message, request_id:'solver-result' }))
  click('Preview repair')
  const error = await screen.findByRole('alert')
  expect(error.textContent).toContain(status)
  expect(error.textContent).toContain(message)
  expect(screen.queryByText('Approve repair')).toBeNull()
  expect(button('Export v1 CSV')).toBeTruthy()
  checkOriginal()
})

it('dropping a solved draft by switching samples cannot resurrect it on refresh', async () => {
  const fetch = await review()
  const selector = screen.getByLabelText('Load sample wedding')
  fireEvent.change(selector, { target: { value:'1' } })
  click('Keep event')
  expect(button('Approve repair')).toBeTruthy()
  fireEvent.change(selector, { target: { value:'1' } })
  click('Load sample')
  expect(button('Generate plan')).toBeTruthy()
  cleanup()
  fetch.mockResolvedValueOnce(reply({status:'ok'}))
  render(<App />)
  await screen.findByText('API connected')
  expect((screen.getByLabelText('Load sample wedding') as HTMLSelectElement).value).toBe('1')
  expect(screen.queryByText('Approve repair')).toBeNull()
  expect(screen.queryByText('Export v1 CSV')).toBeNull()
})

it('keeps a draft through rule preview and drops it only on a confirmed edit, preserving the approval', async () => {
  const fetch = await review()
  const before = JSON.parse(localStorage.getItem(storageKey)!)
  const phrase = 'Meera aur Ishan ko saath bithao.'
  const describe = () => {
    click('Rules')
    click('Describe rules')
    fireEvent.change(screen.getByLabelText('Seating instructions'), { target: { value: phrase } })
    click('Preview rules')
  }
  describe()
  expect(JSON.parse(localStorage.getItem(storageKey)!)).toEqual(before)
  click('Cancel')
  click('Return to plan')
  expect(button('Approve repair')).toBeTruthy()
  describe()
  click('Add 1 rule')
  expect(fetch).toHaveBeenCalledTimes(3)
  const saved = localStorage.getItem(storageKey)!
  const after = JSON.parse(saved)
  expect(saved).not.toContain(phrase)
  expect(after.approved).toEqual(before.approved)
  expect(after.event.input_revision).toBe(before.event.input_revision + 1)
  expect(after.event.rules).toHaveLength(3)
  click('Return to plan')
  checkOriginal()
  expect(screen.queryByText('Approve repair')).toBeNull()
  expect(button('Preview repair')).toBeTruthy()
  click('Discard changes')
  expect(JSON.parse(localStorage.getItem(storageKey)!).event.rules).toEqual(before.approved.event.rules)
  checkOriginal()
})
