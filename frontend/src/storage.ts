import { confirmed, validPlan, type SeatingEvent } from './domain'
import { samples } from './samples'
import { ruleError, tableError, zones } from './setup'
import { initialWorkspace, type Snapshot, type Workspace } from './workspace'

export const storageKey = 'shaadios.event.v1'
type Saved = Pick<Workspace, 'index' | 'event' | 'edited' | 'approved'>

function id(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value === value.trim() && !/[\n\r]/.test(value)
}

function unique(items: { id: string }[]) {
  return Array.isArray(items) && items.every(row => row && id(row.id))
    && new Set(items.map(row => row.id)).size === items.length
}

function validEvent(event: SeatingEvent) {
  if (!event || !Number.isSafeInteger(event.input_revision) || event.input_revision < 1
      || Object.keys(event).some(k => !['guests', 'tables', 'rules', 'input_revision'].includes(k))
      || !unique(event.guests) || !unique(event.tables) || !unique(event.rules)
      || event.tables.length > 50 || confirmed(event).length > 400) return false
  return event.guests.every(g => typeof g.display_name === 'string' && g.display_name.trim()
    && ['confirmed','cancelled'].includes(g.status) && (g.group_id == null || typeof g.group_id === 'string')
    && [g.prefers_warm, g.requires_accessible].every(v => v === undefined || typeof v === 'boolean'))
    && event.tables.every(t => !tableError(t) && typeof t.available === 'boolean'
      && [t.x, t.y].every(x => x === undefined || Number.isFinite(x)))
    && event.rules.every(r => Array.isArray(r.guest_ids) && r.guest_ids.every(id)
      && (r.type === 'allowed_zone'
        ? r.guest_ids.length === 1 && zones.includes(r.zone)
        : ['together', 'separate'].includes(r.type) && r.guest_ids.length === 2))
    && !ruleError(event.guests, event.rules)
}

export function validSnapshot(value: unknown): value is Snapshot {
  const snapshot = value as Snapshot
  if (!snapshot || !validEvent(snapshot.event) || !confirmed(snapshot.event).length
      || !Number.isSafeInteger(snapshot.version) || snapshot.version < 1
      || !Number.isFinite(snapshot.elapsed) || snapshot.elapsed < 0) return false
  const { plan, previous, event, version } = snapshot
  if (!plan || version > event.input_revision) return false
  if (version === 1) {
    if (previous !== undefined || plan.prior_plan_id !== null) return false
  } else {
    if (!id(plan.prior_plan_id) || !previous || typeof previous !== 'object' || Array.isArray(previous)) return false
    const entries = Object.entries(previous)
    if (!entries.length || entries.length > 400 || !entries.every(([guest, table]) => id(guest) && id(table))) return false
  }
  return validPlan({ ...event, previous_assignments: previous, prior_plan_id: plan.prior_plan_id ?? undefined }, plan)
}

// Never restore network state, speculative drafts or comparisons.
export function encode({ index, event, edited, approved }: Saved) {
  return !approved && !edited && index === 0 ? null : JSON.stringify({ index, event, edited, approved })
}

function validIndex(index: unknown): index is Workspace['index'] {
  return index === 'custom' || (typeof index === 'number' && Number.isInteger(index) && !!samples[index])
}

export function restore(raw: string): Workspace | undefined {
  try {
    const { index, event, edited, approved } = JSON.parse(raw) as Saved
    if (!validIndex(index) || typeof edited !== 'boolean' || !validEvent(event)) return
    if (approved !== undefined) {
      if (!validSnapshot(approved) || event.input_revision < approved.event.input_revision
          || (edited && event.input_revision === approved.event.input_revision)) return
      if (!edited && JSON.stringify(event) !== JSON.stringify({ ...approved.event, input_revision: event.input_revision })) return
    }
    return { index, event, edited, approved }
  } catch {
    return
  }
}

export function openWorkspace() {
  try {
    const raw = localStorage.getItem(storageKey)
    if (raw === null) return { workspace: initialWorkspace(), raw }
    const workspace = restore(raw)
    if (workspace) return { workspace, raw }
    // Recover a verified approval independently of a damaged edit.
    try {
      const { index, approved } = JSON.parse(raw)
      if (validSnapshot(approved)) {
        const recovered: Workspace = {
          index: validIndex(index) ? index : 0,
          event: structuredClone(approved.event), edited: false, approved,
        }
        return { workspace: recovered, raw, warning: 'The saved edits failed verification. Restored the last approved plan.' }
      }
    } catch {
      // A truncated record may not contain a recoverable approval.
    }
    return { workspace: initialWorkspace(), raw, warning: 'Saved data failed verification. Showing the sample. Resetting or saving new edits will replace the damaged save.' }
  } catch {
    return { workspace: initialWorkspace(), raw: null, warning: 'Browser storage is unavailable. Changes will only last in this tab.' }
  }
}
