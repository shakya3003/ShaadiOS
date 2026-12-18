import { confirmed, type Guest, type Plan, type SeatingEvent } from './domain'

interface Seating {
  event: SeatingEvent
  assignments: Plan['assignments']
}

function seats({ event, assignments }: Seating) {
  const zones = new Map(event.tables.map(t => [t.id, t.zone]))
  return new Map(confirmed(event).map(guest => {
    const table = assignments[guest.id]
    return [guest.id, { guest, table, warm: guest.prefers_warm ? zones.get(table) === 'warm' : undefined }]
  }))
}

// Compare verified seatings by guest ID. A fresh solve has no history of its own.
export function changes(before: Seating, after: Seating) {
  const old = seats(before)
  const current = seats(after)
  const moved: { guest: Guest; from: string; to: string }[] = []
  const arrivals: { guest: Guest; to: string }[] = []
  const cancellations: { guest: Guest; from: string }[] = []
  const affected = new Set<string>()
  const lost: Guest[] = [], gained: Guest[] = [], missed: Guest[] = []
  let stayed = 0
  for (const [id, { guest, table, warm }] of current) {
    if (warm === false) missed.push(guest)
    const previous = old.get(id)
    if (!previous) {
      arrivals.push({ guest, to: table })
      continue
    }
    if (previous.warm === true && warm === false) lost.push(guest)
    if (previous.warm === false && warm === true) gained.push(guest)
    if (previous.table === table) {
      stayed++
    } else {
      moved.push({ guest, from: previous.table, to: table })
      affected.add(previous.table).add(table)
    }
  }
  for (const [id, { guest, table }] of old) {
    if (!current.has(id)) cancellations.push({ guest, from: table })
  }
  return { moved, stayed, arrivals, cancellations, affected, lost, gained, missed }
}

export type Changes = ReturnType<typeof changes>
