import type { Guest, Rule, SeatingEvent, Zone } from './domain'
import { nextIds, ruleError, zones } from './setup'

export interface Instruction {
  text: string
  guests: Guest[]
}

export type Intent = { type: 'together' | 'separate' } | { type: 'allowed_zone'; zone: Zone }
export interface Suggestion {
  rule: Rule
  status: 'New' | 'Already set' | 'Repeated'
}

export const limit = 500
const normalize = (s: string) => s.normalize('NFKC').replace(/[’‘]/g, "'").trim().toLowerCase().replace(/[^\S\n]+/g, ' ')
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// Resolve people here, never from model output. Match a full alias before its shorter prefix.
export function instructions(input: string, event: SeatingEvent): Instruction[] {
  const text = input.length <= limit ? normalize(input) : ''
  if (!text || text.length > limit) throw new Error('Enter 1–500 characters.')
  if (/@\d/.test(text)) throw new Error('Use names or #guest_id for guests.')
  const aliases = new Map<string, Guest[]>()
  for (const g of event.guests) {
    for (const alias of new Set([normalize(g.display_name), '#' + normalize(g.id)])) {
      if (!alias || !text.includes(alias)) continue
      if (!aliases.has(alias)) aliases.set(alias, [])
      aliases.get(alias)!.push(g)
    }
  }
  const keys = [...aliases.keys()].sort((a, b) => b.length - a.length)
  const mentions: Guest[] = []
  const mask = new RegExp('(^|[\\s,;.?!()"])(' + keys.map(escape).join('|') + ')(?=$|[\\s,;.?!()"])', 'gu')
  const masked = keys.length ? text.replace(mask, (whole, space, key, position) => {
    if (key === 'a' && /^ (?:warm|cold|neutral|table)\b/.test(text.slice(position + whole.length))) return whole
    const guests = aliases.get(key)!
    if (guests.length !== 1) {
      const options = guests.slice(0, 3).map(g => '#' + g.id).join(' or ')
      throw new Error('More than one guest matches “' + key + '”. Use a guest ID such as ' + options + '.')
    }
    if (guests[0].status !== 'confirmed') {
      throw new Error(guests[0].display_name + ' is cancelled. Confirm their RSVP first.')
    }
    return space + '@' + mentions.push(guests[0])
  }) : text

  const lines = masked.replace(/\bplease,\s+/g, 'please ')
    .split(/[.!?;,\n]+|\s+(?:and|then|aur)\s+(?=(?:seat|put|place|keep|separate|don't|do not|never|@\d+ (?:needs?|requires?)(?! to\b))\b)/)
    .map(line => line.trim().replace(/^(?:(?:please|and|aur|then) )+/, '')).filter(Boolean)
  if (!lines.length || lines.length > 8) throw new Error('Use up to eight short sentences, one rule per sentence.')
  return lines.map((line, i) => {
    const guests: Guest[] = []
    const phrase = line.replace(/@(\d+)/g, (_, n) => '@' + guests.push(mentions[Number(n) - 1]))
    const prefix = 'Instruction ' + (i + 1) + ' · '
    if (/\b(?:prefers?|preferably|if possible|would like|pasand|koshish|ideally)\b/.test(phrase)) {
      throw new Error(prefix + 'These are required rules. For a warmth preference, edit the guest under Guests.')
    }
    if (!guests.length || guests.length > 2 || phrase.includes('#')) {
      throw new Error(prefix + 'Use one or two confirmed names or #guest_id values from the guest list.')
    }
    if (guests.length === 2 && guests[0].id === guests[1].id) {
      throw new Error(prefix + 'Choose two different guests for a pair.')
    }
    return { text: phrase, guests }
  })
}

// Canonicalize only after matching the guest list, so aliases are never rewritten.
function recognized(phrase: string): Intent | undefined {
  const text = phrase
    .replace(/\bshouldn't\b/g, 'should not').replace(/\bcan't\b/g, 'cannot')
    .replace(/\bbe seated\b/g, 'sit')
    .replace(/\bshare (?:a|the same) table$/g, 'sit together')
    .replace(/\b(?:baithao|bithaao|bithana|bitha do|baitha do)\b/g, 'bithao')
    .replace(/\b(?:ek )?saa?th(?: mein)?\b/g, 'saath')
    .replace(/\balag[ -]alag\b/g, 'alag')

  const zone = text.match(/^@1 (?:needs?|requires?|must have|must (?:sit|be) (?:in|at)) (?:a |the )?(warmth|warm|cold|neutral)(?: (?:table|zone|seat|seating))?$/)
    ?? text.match(/^(?:seat|place|put) @1 (?:in|at) (?:a |the )?(warm|cold|neutral) (?:table|zone)$/)
    ?? text.match(/^@1 ko (warm|garam|cold|thanda|thandi|neutral) (?:table|zone|seat|jagah) (?:chahiye|chahie|chaiye)$/)
    ?? text.match(/^@1 ko (warm|garam|cold|thanda|thandi|neutral) (?:table|zone) (?:par|pe|mein) bithao$/)
  if (zone) {
    const value = zone[1]
    return { type: 'allowed_zone', zone: value === 'neutral' ? value : /^(warm|warmth|garam)$/.test(value) ? 'warm' : 'cold' }
  }

  // Match the entire instruction. A negative must never fall through to a positive substring.
  if (/^(?:(?:seat|put|keep|place) )?@1 (?:and|&) @2 (?:(?:(?:must|should|need to|have to) )?(?:sit|be) )?(?:together|at the same table)$/.test(text)
      || /^(?:(?:seat|put|place|keep) @1|@1 (?:must|should|needs to) sit) (?:with|at the same table as) @2$/.test(text)
      || /^@1 (?:aur|and|&) @2 (?:ko )?saath bithao$/.test(text)
      || /^@1 ko @2 ke saath bithao$/.test(text)) return { type: 'together' }

  if (/^(?:(?:don't|do not|never) (?:seat|put|keep|place) @1 (?:and|&) @2|@1 (?:and|&) @2 (?:must not|cannot|should not) (?:sit|be)) (?:together|at the same table)$/.test(text)
      || /^(?:(?:don't|do not|never) (?:seat|put|place) @1|@1 (?:must not|cannot|should not) sit) with @2$/.test(text)
      || /^(?:(?:seat|put|keep|place) )?@1 (?:and|&) @2 (?:(?:(?:must|should|need to|have to) )?(?:sit|be) )?(?:apart|separate|separately|at different tables|at separate tables)$/.test(text)
      || /^separate @1 (?:from|and|&) @2$/.test(text)
      || /^(?:(?:seat|put|place|keep) @1|@1 (?:must|should|needs to) sit) (?:away|apart|separate) from @2$/.test(text)
      || /^@1 (?:aur|and|&) @2 (?:ko )?(?:alag|saath (?:mat|nahi)) bithao$/.test(text)
      || /^@1 ko @2 (?:se alag|ke saath (?:mat|nahi)) bithao$/.test(text)) return { type: 'separate' }
}

export function localIntent({ text }: Instruction, index: number): Intent {
  const intent = recognized(text)
  if (intent) return intent
  throw new Error('Instruction ' + (index + 1) + ' · Check the names and use one of the example phrases for a pair or required zone.')
}

function sameRule(a: Rule, b: Rule) {
  if (a.type !== b.type) return false
  if (a.type === 'allowed_zone' && b.type === 'allowed_zone') {
    return a.guest_ids[0] === b.guest_ids[0] && a.zone === b.zone
  }
  return a.guest_ids.every(id => b.guest_ids.some(other => other === id))
}

export function proposals(event: SeatingEvent, lines: Instruction[], intents: unknown): Suggestion[] {
  if (!Array.isArray(intents) || !lines.length || lines.length !== intents.length) {
    throw new Error('Could not verify every suggestion. Try shorter sentences.')
  }
  const ids = nextIds('R', event.rules.map(r => r.id), lines.length)
  const added: Rule[] = []
  return lines.map(({ guests }, i) => {
    const intent = intents[i]
    const [a, b] = guests.map(g => g.id)
    const id = ids[i]
    let rule: Rule
    if (guests.length === 1 && intent?.type === 'allowed_zone' && zones.includes(intent.zone)
        && Object.keys(intent).length === 2) {
      rule = { id, type:'allowed_zone', guest_ids:[a], zone:intent.zone }
    } else if (guests.length === 2 && ['together','separate'].includes(intent?.type)
        && Object.keys(intent).length === 1) {
      rule = { id, type:intent.type, guest_ids:[a,b] }
    } else {
      throw new Error('Instruction ' + (i + 1) + ' · Could not verify this rule. Review the names and wording.')
    }
    const known = recognized(lines[i].text)
    if (known && (known.type !== intent.type || (known.type === 'allowed_zone' && known.zone !== intent.zone))) {
      throw new Error('Instruction ' + (i + 1) + ' · The suggestion conflicts with the wording. Try a local preview.')
    }
    if (event.rules.some(r => sameRule(rule, r))) return { rule, status:'Already set' }
    if (added.some(r => sameRule(rule, r))) return { rule, status:'Repeated' }
    added.push(rule)
    const issue = ruleError(event.guests, [...event.rules, ...added])
    if (issue) throw new Error('Instruction ' + (i + 1) + ' · ' + issue)
    return { rule, status:'New' }
  })
}

// Offer examples that refer to this event, without changing or disclosing the guest list.
export function examplesFor(event: SeatingEvent) {
  const used = new Set(event.rules.flatMap(rule => rule.guest_ids))
  const available = event.guests.filter(g => g.status === 'confirmed' && !used.has(g.id))
  const names = available.filter(g => !g.requires_accessible).concat(available.filter(g => g.requires_accessible))
    .slice(0, 5).map(g => {
      const name = normalize(g.display_name)
      const ambiguous = event.guests.some(other => other.id !== g.id && normalize(other.display_name) === name)
      return ambiguous ? '#' + g.id : g.display_name
    })
  const [a, b, c, d, e] = names
  const english: string[] = []
  const hinglish: string[] = []
  if (b) {
    english.push('Keep ' + a + ' and ' + b + ' together.')
    hinglish.push(a + ' aur ' + b + ' ko saath bithao.')
  }
  if (d) {
    english.push('Seat ' + c + ' and ' + d + ' apart.')
    hinglish.push(c + ' aur ' + d + ' ko alag bithao.')
  }
  const single = e ?? c ?? a
  const zone = zones.find(z => event.tables.some(t => t.available && t.zone === z))
  if (single && zone) {
    english.push(single + ' needs a ' + zone + ' table.')
    hinglish.push(single + ' ko ' + zone + ' table chahiye.')
  }
  const examples = { English: english.join('\n'), Hinglish: hinglish.join('\n') }
  try {
    for (const text of Object.values(examples)) {
      const lines = instructions(text, event)
      proposals(event, lines, lines.map(localIntent))
    }
    return examples
  } catch {
    // Ambiguous aliases and unsupported punctuation still work in the manual editor.
    return undefined
  }
}
