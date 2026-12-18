// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { approvedCsv } from './csv'
import { encode, openWorkspace, restore, storageKey, validSnapshot } from './storage'
import { freshPlan, plan, repaired } from './testPlans'
import { initialWorkspace, type Snapshot, type Workspace } from './workspace'

function saved(): Workspace & { approved: Snapshot } {
  const event = structuredClone(initialWorkspace().event)
  event.input_revision = 2
  event.tables[0].zone = 'cold'
  const approved = { event: structuredClone(event), version: 2, elapsed: 36, plan: repaired(), previous: plan().assignments }
  return { event, index: 0, approved, edited: false }
}

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
})

it('restores a repair including its original move list, and drops temporary request state', () => {
  const value = saved()
  expect(restore(encode(value)!)).toEqual(value)
  value.event.input_revision++
  value.edited = true
  value.event.guests[0].display_name = 'Unapproved name'
  const transient = { ...value, pending:{id:9,revision:3}, error:{message:'failed'},
    draft:{plan:plan(), elapsed:9}, fresh:{plan:freshPlan(), elapsed:4} }
  const raw = encode(transient)!
  expect(JSON.parse(raw)).toEqual(value)
  const restored = restore(JSON.stringify(transient))!
  expect(restored).toEqual(value)
  expect(restored.approved?.plan.moved_guests).toHaveLength(4)
  expect(restored.approved?.event.guests[0].display_name).toBe('Asha')
  expect(encode(initialWorkspace())).toBeNull()
  expect(restore(encode(initialWorkspace(2))!)).toEqual(initialWorkspace(2))
})

it('rejects unknown, corrupted or inconsistent approvals and refuses to export them', () => {
  expect(restore('truncated')).toBeUndefined()
  expect(restore('null')).toBeUndefined()
  expect(restore('{"index":999}')).toBeUndefined()
  const corrupt: ((s: Snapshot) => void)[] = [
    s => { s.version = 0 },
    s => { s.previous = undefined },
    s => { s.plan.moved_guests.pop() },
    s => { s.plan.assignments.asha = 'N2' },
    s => { s.plan.metrics.warm_met++ },
    s => { s.event.guests.push(s.event.guests[0]) },
    s => { s.event.tables[0].accessible_slots = -1 },
    s => { s.event.rules[0].guest_ids[0] = 'missing' },
    s => { s.event.tables[0].available = false },
    s => { s.event.input_revision++ },
  ]
  for (const damage of corrupt) {
    const state = saved()
    damage(state.approved)
    expect(validSnapshot(state.approved)).toBe(false)
    expect(() => approvedCsv(state.approved)).toThrow('could not be verified')
    expect(restore(encode(state)!)).toBeUndefined()
  }
})

it('recovers the approved version when only editable inputs are invalid', () => {
  const state = saved()
  state.event.tables[0].capacity = 0
  localStorage.setItem(storageKey, encode(state)!)
  const recovered = openWorkspace()
  expect(recovered.warning).toContain('Restored')
  expect(recovered.workspace).toEqual(saved())
  localStorage.setItem(storageKey, '{')
  expect(openWorkspace().workspace).toEqual(initialWorkspace())
  expect(openWorkspace().warning).toContain('failed verification')
})

it('keeps the planner usable when the browser refuses storage', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked') })
  expect(openWorkspace().workspace).toEqual(initialWorkspace())
  expect(openWorkspace().warning).toContain('unavailable')
})

it('emits only approved identifiers, names, tables and versions, escaping quoted text and line breaks', () => {
  const state = saved()
  state.event.guests[0].display_name = 'Unapproved name'
  state.approved.event.guests[0].display_name = 'आशा, "A"\nGuest'
  state.approved.event.guests.push({id:'cancelled', display_name:'Absent', status:'cancelled'})
  const csv = approvedCsv(state.approved)
  expect(csv.startsWith('guest_id,display_name,table_id,plan_version\r\n"asha","आशा, ""A""\nGuest","W2",2\r\n')).toBe(true)
  expect(csv.trim().split('\r\n')).toHaveLength(41)
  expect(csv).not.toMatch(/Unapproved|Absent|accessible|warmth|together|separate|r1|request_id/)
})

it.each(['=3+2','+5','-1','@name','＝1','＋1','－1','＠name','  =4','\tname','\rname','\nname','\u200b=1'])(
  'prefixes a formula-like name with a text marker %#', name => {
    const {approved} = saved()
    approved.event.guests[0].display_name = name
    expect(approvedCsv(approved)).toContain('"asha","\'' + name + '","W2",2')
  },
)

it('protects IDs as well as names without changing the approved snapshot', () => {
  const state = initialWorkspace()
  const snapshot = { version:1, event:structuredClone(state.event), plan:plan(), elapsed:5 }
  snapshot.event.guests.find(g => g.id === 'maya')!.id = '@ID'
  delete snapshot.plan.assignments.maya
  snapshot.plan.assignments['@ID'] = 'N1'
  snapshot.event.tables.find(t => t.id === 'N1')!.id = '=T'
  for (const id of Object.keys(snapshot.plan.assignments)) {
    if (snapshot.plan.assignments[id] === 'N1') snapshot.plan.assignments[id] = '=T'
  }
  const before = structuredClone(snapshot)
  expect(approvedCsv(snapshot)).toContain('"\'@ID","Maya","\'=T",1')
  expect(snapshot).toEqual(before)
})
