import type { Guest } from './domain'

type Row = { line: number; cells: string[] }
type Parsed = { guests: Guest[]; errors: string[] }
export const guestHeader = 'guest_id,display_name,group_id,status,requires_accessible,prefers_warm'

// Count physical lines, including line breaks inside quoted fields.
function readRows(source: string): Row[] {
  const text = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const rows: Row[] = []
  let line = 1, start = 1, cell = '', quoted = false, closed = false
  let cells: string[] = []
  for (let i = 0; i <= text.length; i++) {
    const c = text[i] ?? '\n'
    if (quoted) {
      if (i === text.length) throw new Error('Row ' + start + ' · Unclosed quote.')
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++ }
      else if (c === '"') { quoted = false; closed = true }
      else {
        if (c === '\n') line++
        cell += c
      }
    } else if (c === ',' || c === '\n') {
      if (c === ',' || cells.length || cell.trim() || closed) cells.push(cell.trim())
      if (c === '\n') {
        if (cells.length) rows.push({ line: start, cells })
        cells = []
        start = ++line
      }
      cell = ''
      closed = false
    } else if (closed || (c === '"' && cell !== '')) {
      throw new Error('Row ' + start + ' · Unexpected character near a quote.')
    } else if (c === '"') quoted = true
    else cell += c
  }
  return rows
}

export function parseGuests(text: string, existing: Guest[] = []): Parsed {
  let rows: Row[]
  try { rows = readRows(text) }
  catch (error) { return { guests: [], errors: [(error as Error).message] } }
  const header = rows.shift()
  const columns = header?.cells.map(c => c === 'id' ? 'guest_id' : c) ?? []
  const allowed = guestHeader.split(',')
  const errors: string[] = []
  const guests: Guest[] = []
  if (!columns.includes('guest_id') || !columns.includes('display_name')) {
    errors.push('Row 1 · Include guest_id and display_name headers.')
  }
  if (new Set(columns).size !== columns.length || columns.some(c => !allowed.includes(c))) {
    errors.push('Row 1 · Remove repeated or unsupported headers.')
  }
  if (!rows.length) errors.push('Add at least one guest row.')
  if (errors.length) return { guests, errors }

  const seen = new Set(existing.map(g => g.id))
  let total = existing.filter(g => g.status === 'confirmed').length
  for (const { line, cells } of rows) {
    const problem = (message: string) => errors.push('Row ' + line + ' · ' + message)
    if (cells.length !== columns.length) { problem('Expected ' + columns.length + ' fields.'); continue }
    const field = (name: string) => cells[columns.indexOf(name)]
    const flag = (name: string) => {
      const value = field(name)?.toLowerCase() ?? ''
      if (['true', 'yes', '1'].includes(value)) return true
      if (!['false', 'no', '0', ''].includes(value)) problem('Use true or false for ' + name + '.')
      return false
    }
    const id = field('guest_id')
    const display_name = field('display_name')
    const status = field('status')?.toLowerCase() ?? 'confirmed'
    if (!id || id.includes('\n')) problem('Provide a guest ID on one line.')
    else if (seen.has(id)) problem('Duplicate guest ID.')
    if (!display_name) problem('Enter a display name.')
    seen.add(id)
    if (status !== 'confirmed' && status !== 'cancelled') {
      problem('Status must be confirmed or cancelled.')
      continue
    }
    if (status === 'confirmed' && ++total === 401) problem('Up to 400 guests can be confirmed.')
    guests.push({ id, display_name, status, group_id: field('group_id') || null,
      requires_accessible: flag('requires_accessible'), prefers_warm: flag('prefers_warm') })
  }
  return { guests: errors.length ? [] : guests, errors }
}
