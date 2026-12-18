import { occupants, validPlan, type Guest, type Rule, type SeatingEvent } from './domain'
import type { Snapshot } from './workspace'

function sameRows<T extends { id: string }>(before: T[], after: T[], fields: (row: T) => unknown[]) {
  if (before.length !== after.length) return false
  const rows = new Map(before.map(row => [row.id, JSON.stringify(fields(row))]))
  return after.every(row => rows.get(row.id) === JSON.stringify(fields(row)))
}

const guestFields = (g: Guest) => [g.display_name, g.status, g.group_id, g.requires_accessible, g.prefers_warm]
const ruleFields = (r: Rule) => [r.type, r.guest_ids, r.type === 'allowed_zone' ? r.zone : null]

export function heaterBound(approved: Snapshot, event: SeatingEvent) {
  const { event: old, plan, previous } = approved
  if (old.tables.length !== event.tables.length
      || !sameRows(old.guests, event.guests, guestFields) || !sameRows(old.rules, event.rules, ruleFields)) return
  const next = new Map(event.tables.map(t => [t.id, t]))
  let failed: string | undefined
  for (const t of old.tables) {
    const now = next.get(t.id)
    if (!now || now.capacity !== t.capacity || now.accessible_slots !== t.accessible_slots
        || now.available !== t.available || now.x !== t.x || now.y !== t.y) return
    if (now.zone === t.zone) continue
    if (failed || !t.available || t.zone !== 'warm' || now.zone !== 'cold') return
    failed = t.id
  }
  if (!failed || !validPlan({
    ...old, previous_assignments: previous, prior_plan_id: plan.prior_plan_id ?? undefined,
  }, plan)) return
  const seated = occupants(old, plan.assignments)
  if (old.tables.some(t => t.available && seated.get(t.id)?.length !== t.capacity)) return
  const atTable = seated.get(failed)!
  const present = new Set(atTable.map(g => g.id))
  const required = new Set<string>()
  const links = new Map(atTable.map(g => [g.id, new Set<string>()]))
  for (const rule of old.rules) {
    if (!rule.guest_ids.every(id => present.has(id))) continue
    if (rule.type === 'allowed_zone' && rule.zone !== 'cold') required.add(rule.guest_ids[0])
    if (rule.type === 'together') {
      const [a, b] = rule.guest_ids
      links.get(a)!.add(b)
      links.get(b)!.add(a)
    }
  }
  if (!required.size) return
  // Set iteration also visits newly added companions, including chains and cycles.
  const leaving = new Set(required)
  for (const id of leaving) for (const companion of links.get(id)!) leaving.add(companion)
  return {
    table: failed,
    required: atTable.filter(g => required.has(g.id)),
    companions: atTable.filter(g => leaving.has(g.id) && !required.has(g.id)),
    minimum: 2 * leaving.size,
  }
}
