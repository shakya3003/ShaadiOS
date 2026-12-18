import type { Plan } from './domain'
import { sample } from './samples'

export function initialPlan(): Plan {
  const event = sample(0, 1)
  return {
    request_id: 'sample-request', input_revision: 1, solver_ms: 4, duration_ms: 10,
    plan_id: 'draft-1', prior_plan_id: null, status: 'OPTIMAL', validation: { hard_violations: 0 },
    assignments: Object.fromEntries(event.guests.map((guest, i) => [guest.id, event.tables[Math.floor(i / 10)].id])),
    moved_guests: [],
    metrics: { warm_met: 17, warm_requested: 17, missed_warm: 0, family_splits: 0, preference_penalty: 0,
      move_count: 0, unchanged_count: 0, affected_tables: [] },
  }
}

export function plan() {
  const result = initialPlan()
  // Noor and Asha need the two distinct accessible slots.
  result.assignments.noor = 'W2'
  result.assignments.rohan = 'W1'
  return result
}


export function repaired(): Plan {
  const old = plan()
  const assignments: Plan['assignments'] = { ...old.assignments, asha: 'W2', ravi: 'W2', noor: 'W1', anika: 'W1' }
  return {
    ...old, input_revision: 2, request_id: 'repair-request', plan_id: 'draft-2', prior_plan_id: old.plan_id,
    assignments, moved_guests: ['anika', 'asha', 'noor', 'ravi'].map(id => ({
      guest_id: id, old_table_id: old.assignments[id], new_table_id: assignments[id],
    })),
    metrics: {
      ...old.metrics, warm_met: 8, missed_warm: 9, preference_penalty: 18,
      move_count: 4, unchanged_count: 36, affected_tables: ['W1', 'W2'],
    },
  }
}

export function freshPlan(): Plan {
  const result = repaired()
  return {
    ...result, request_id: 'fresh-request', plan_id: 'fresh-2', prior_plan_id: null, moved_guests: [],
    metrics: { ...result.metrics, move_count: 0, unchanged_count: 0, affected_tables: [] },
  }
}
