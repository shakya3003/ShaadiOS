import type { Guest, Rule, Table, Zone } from './domain'

export const zones: Zone[] = ['warm', 'neutral', 'cold']

export function tableError(table: Omit<Table, 'id'>) {
  if (!Number.isSafeInteger(table.capacity) || table.capacity < 1) return 'Enter a positive whole number of seats.'
  if (!Number.isSafeInteger(table.accessible_slots) || table.accessible_slots < 0
    || table.accessible_slots > table.capacity) return 'Accessible slots must be between zero and the table capacity.'
  if (!zones.includes(table.zone)) return 'Select a table zone.'
}

export function nextIds(prefix: string, existing: string[], count: number) {
  const ids = new Set(existing)
  const result: string[] = []
  for (let i = 1; result.length < count; i++) {
    const id = prefix + String(i).padStart(2, '0')
    if (!ids.has(id)) result.push(id)
  }
  return result
}

export function ruleError(guests: Guest[], rules: Rule[]) {
  const people = new Set(guests.map(g => g.id))
  const pairs = new Map<string, string>()
  const required = new Map<string, string>()
  for (const rule of rules) {
    const [a, b] = rule.guest_ids
    if (rule.guest_ids.some(id => !people.has(id))) return 'Select a guest from the list.'
    if (rule.type === 'allowed_zone') {
      if (!zones.includes(rule.zone)) return 'Select a required zone.'
      if (required.has(a)) return required.get(a) === rule.zone
        ? 'This zone rule already exists.' : 'A guest can require only one zone. Edit the existing rule.'
      required.set(a, rule.zone)
    } else {
      if (!b || a === b) return 'Select two different guests.'
      const key = JSON.stringify([a, b].sort())
      if (pairs.has(key)) return pairs.get(key) === rule.type
        ? 'This pair rule already exists.' : 'These guests cannot be both together and separate.'
      pairs.set(key, rule.type)
      if (pairs.size > 1000) return 'Up to 1,000 required pairs are supported.'
    }
  }
}
