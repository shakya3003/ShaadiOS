import { confirmed, type Guest, type SeatingEvent, type Table } from './domain'
import { nextIds, tableError } from './setup'

// Keep partially typed numbers editable. Only a valid preview can be applied.
export interface LayoutInput {
  guests: string
  seats: string
  count?: string
  sizes: Partial<Record<number, string>>
}

export interface Layout {
  guests: number
  count: number
  tables: Table[]
  spare: number
  issue?: string
}

const positive = (n: number) => Number.isSafeInteger(n) && n > 0

export function layout(input: LayoutInput, current?: SeatingEvent, reserved: string[] = []): Layout {
  const people = current && confirmed(current)
  const guests = Number(input.guests)
  const seats = Number(input.seats)
  const existing = current?.tables ?? []
  const closed = existing.filter(t => !t.available).length
  const suggested = positive(guests) && positive(seats)
    ? Math.max(existing.length, Math.ceil(guests / seats) + closed) : 0
  const count = input.count === undefined ? suggested : Number(input.count)
  const invalid = (issue: string): Layout => ({guests, count, tables: [], spare: 0, issue})

  if (!positive(guests) || guests > 400) return invalid('Enter a whole number from 1 to 400 guests.')
  if (!positive(seats)) return invalid('Enter a positive whole number of seats per table.')
  if (!positive(count) || count > 50) {
    return invalid(input.count === undefined
      ? 'This layout exceeds 50 tables. Increase the seats per table or set individual sizes.'
      : 'Choose between 1 and 50 tables.')
  }
  if (count < existing.length) return invalid('To remove tables from the current venue, choose them under Venue.')

  const ids = nextIds('T', [...existing.map(t => t.id), ...reserved], count - existing.length)
  const tables = Array.from({length:count}, (_, i): Table => {
    const table = existing[i]
    if (table && !table.available) return table
    const capacity = Number(input.sizes[i] ?? input.seats)
    if (table) return { ...table, capacity }
    return { id: ids[i - existing.length], capacity, zone:'neutral', accessible_slots:0, available:true }
  })

  let total = 0, accessible = 0
  for (const table of tables) {
    const error = tableError(table)
    if (error) return {guests, count, tables, spare:0, issue:'Table ' + table.id + ' · ' + error}
    if (!table.available) continue
    total += table.capacity
    accessible += table.accessible_slots
  }
  if (!Number.isSafeInteger(total)) return {guests, count, tables, spare:0, issue:'The total seat count is too large.'}
  const spare = total - guests
  const needed = people?.filter(g => g.requires_accessible).length ?? 0
  let issue: string | undefined
  if (spare < 0) issue = 'Add ' + -spare + ' more ' + (spare === -1 ? 'seat' : 'seats') + ' for this guest count.'
  else if (needed > accessible) issue = 'Increase accessible slots in Venue. ' + needed + (needed === 1 ? ' guest needs' : ' guests need') + ' accessible seating.'
  return {guests, count, tables, spare, issue}
}

function numberedGuests(count: number, existing: Guest[] = []): Guest[] {
  const used = new Set(existing.flatMap(g => [g.id.toLowerCase(), g.display_name.trim().toLowerCase()]))
  let cursor = 1
  return Array.from({length:count}, () => {
    let number: string
    do {
      number = String(cursor++).padStart(3, '0')
    } while (used.has('g' + number) || used.has('guest ' + number))
    return {id:'G' + number, display_name:'Guest ' + number, status:'confirmed'}
  })
}

export function numberedEvent(count: number, tables: Table[]): SeatingEvent {
  return {input_revision:1, guests:numberedGuests(count), tables, rules:[]}
}

// An existing headcount can decrease only through explicit RSVP choices.
export function resizeGuests(event: SeatingEvent, count: number, cancel: ReadonlySet<string>, reserved: Guest[] = []) {
  if (!positive(count) || count > 400) return
  const difference = count - confirmed(event).length
  if (difference === 0) return event.guests
  if (difference > 0) {
    return [...event.guests, ...numberedGuests(difference, [...event.guests, ...reserved])]
  }
  const updated = event.guests.map(g => cancel.has(g.id) ? {...g, status:'cancelled' as const} : g)
  if (updated.filter(g => g.status === 'confirmed').length === count) return updated
}

// Trim unused seats from the last open table first. Keep each table and all accessible slots.
export function fitSizes(preview: Layout): LayoutInput['sizes'] | undefined {
  if (preview.issue || preview.spare <= 0) return
  const sizes: LayoutInput['sizes'] = {}
  let remaining = preview.spare
  for (let i = preview.tables.length - 1; i >= 0; i--) {
    const table = preview.tables[i]
    if (!table.available) continue
    const remove = Math.min(remaining, table.capacity - Math.max(1, table.accessible_slots))
    sizes[i] = String(table.capacity - remove)
    remaining -= remove
  }
  if (remaining === 0) return sizes
}
