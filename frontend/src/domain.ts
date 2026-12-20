export type Zone = 'warm' | 'neutral' | 'cold'

export interface Guest {
  id: string
  display_name: string
  status: 'confirmed' | 'cancelled'
  group_id?: string | null
  requires_accessible?: boolean
  prefers_warm?: boolean
}

export interface Table {
  id: string
  capacity: number
  accessible_slots: number
  zone: Zone
  available: boolean
  x?: number
  y?: number
}

export type Rule =
  | { id: string; type: 'together' | 'separate'; guest_ids: [string, string] }
  | { id: string; type: 'allowed_zone'; guest_ids: [string]; zone: Zone }

export interface SeatingEvent {
  input_revision: number
  guests: Guest[]
  tables: Table[]
  rules: Rule[]
}

export interface RequestData extends SeatingEvent {
  previous_assignments?: Record<string, string>
  prior_plan_id?: string
}

export interface Metrics {
  warm_requested: number
  warm_met: number
  missed_warm: number
  family_splits: number
  preference_penalty: number
  move_count: number
  unchanged_count: number
  affected_tables: string[]
}

export interface Move {
  guest_id: string
  old_table_id: string
  new_table_id: string
}

export interface Plan {
  request_id: string
  status: 'FEASIBLE' | 'OPTIMAL'
  input_revision: number
  duration_ms: number
  solver_ms: number
  plan_id: string
  prior_plan_id: string | null
  assignments: Record<string, string>
  validation: { hard_violations: 0 }
  metrics: Metrics
  moved_guests: Move[]
}

export type Result = { plan: Plan; elapsed: number }

export const confirmed = (event: SeatingEvent) => event.guests.filter(g => g.status === 'confirmed')
export const openSeats = (event: SeatingEvent) => event.tables.reduce((total, t) => total + (t.available ? t.capacity : 0), 0)

// Numbered guests would otherwise all appear as "G" on the floor plan.
export function guestMark(guest: Guest) {
  const number = /^G(\d{3,})$/.exec(guest.id)?.[1]
  return number && guest.display_name === 'Guest ' + number
    ? number.replace(/^0+(?=\d)/, '')
    : [...guest.display_name][0]
}

export function occupants(event: SeatingEvent, assignments: Plan['assignments']) {
  const groups = new Map<string, Guest[]>()
  for (const guest of confirmed(event)) {
    if (!Object.hasOwn(assignments, guest.id)) continue
    const table = assignments[guest.id]
    if (!groups.has(table)) groups.set(table, [])
    groups.get(table)!.push(guest)
  }
  return groups
}

// Check the response against the specific request before presenting any seats.
export function validPlan(event: RequestData, value: unknown): value is Plan {
  const plan = value as Plan
  if (!plan || !['OPTIMAL', 'FEASIBLE'].includes(plan.status)
    || plan.input_revision !== event.input_revision || !plan.plan_id || typeof plan.plan_id !== 'string'
    || plan.prior_plan_id !== (event.prior_plan_id ?? null) || plan.prior_plan_id === plan.plan_id
    || plan.validation?.hard_violations !== 0 || !plan.request_id || typeof plan.request_id !== 'string'
    || ![plan.duration_ms, plan.solver_ms].every(n => Number.isFinite(n) && n >= 0)
    || !plan.assignments || typeof plan.assignments !== 'object' || Array.isArray(plan.assignments)
    || !plan.metrics || !Array.isArray(plan.moved_guests)) return false

  const guests = confirmed(event)
  const tables = new Map(event.tables.filter(t => t.available).map(t => [t.id, t]))
  const seats = new Map(Object.entries(plan.assignments))
  if (seats.size !== guests.length) return false
  const families = new Map<string, Set<string>>()
  let warm = 0, requested = 0
  for (const guest of guests) {
    const table = tables.get(seats.get(guest.id) ?? '')
    if (!table) return false
    if (guest.prefers_warm) {
      requested++
      if (table.zone === 'warm') warm++
    }
    if (guest.group_id?.trim()) {
      const id = guest.group_id
      if (!families.has(id)) families.set(id, new Set())
      families.get(id)!.add(table.id)
    }
  }
  for (const [id, group] of occupants(event, plan.assignments)) {
    const table = tables.get(id)!
    if (group.length > table.capacity || group.filter(g => g.requires_accessible).length > table.accessible_slots) return false
  }
  for (const rule of event.rules) {
    const [a, b] = rule.guest_ids
    if (rule.type === 'allowed_zone') {
      if (seats.has(a) && tables.get(seats.get(a)!)?.zone !== rule.zone) return false
    } else if (b !== undefined && seats.has(a) && seats.has(b)
      && (seats.get(a) === seats.get(b)) !== (rule.type === 'together')) return false
  }
  const splits = [...families.values()].reduce((total, group) => total + group.size - 1, 0)
  const metrics = plan.metrics
  if (metrics.warm_met !== warm || metrics.warm_requested !== requested
      || metrics.missed_warm !== requested - warm || metrics.family_splits !== splits
      || metrics.preference_penalty !== 2 * (requested - warm) + splits) return false

  const old = new Map(Object.entries(event.previous_assignments ?? {}))
  const returning = guests.filter(g => old.has(g.id))
  const moved = new Set(returning.filter(g => old.get(g.id) !== seats.get(g.id)).map(g => g.id))
  if (metrics.move_count !== moved.size || metrics.unchanged_count !== returning.length - moved.size) return false
  const affected = new Set<string>()
  for (const row of plan.moved_guests) {
    if (!row || !moved.delete(row.guest_id) || row.old_table_id !== old.get(row.guest_id)
      || row.new_table_id !== seats.get(row.guest_id)) return false
    affected.add(row.old_table_id).add(row.new_table_id)
  }
  return !moved.size && Array.isArray(metrics.affected_tables) && metrics.affected_tables.length === affected.size
    && metrics.affected_tables.every(id => affected.delete(id))
}

export const seconds = (ms: number) => ms < 1000 ? ms + ' ms' : (ms / 1000).toFixed(2) + ' s'
