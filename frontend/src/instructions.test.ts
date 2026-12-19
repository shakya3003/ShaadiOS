import { expect, it } from 'vitest'
import { examplesFor, instructions, localIntent, proposals } from './instructions'
import { sample } from './samples'

function preview(text: string, event = sample(0, 1)) {
  const lines = instructions(text, event)
  return proposals(event, lines, lines.map(localIntent))
}

it('resolves the same English and Hinglish batch with local guest IDs and no side effects', () => {
  const event = structuredClone(sample(0, 7))
  const original = structuredClone(event)
  const english = preview("Keep Meera and Ishan together. Don't seat Zara and Noor together. Rohan needs a warm table.", event)
  const hindi = preview('Meera aur Ishan ko saath bithao, Zara aur Noor ko alag bithao, aur Rohan ko warm table chahiye.', event)
  expect(hindi).toEqual(english)
  expect(english).toEqual([
    {status:'New', rule:{id:'R01',type:'together',guest_ids:['meera','ishan']}},
    {status:'New', rule:{id:'R02',type:'separate',guest_ids:['zara','noor']}},
    {status:'New', rule:{id:'R03',type:'allowed_zone',guest_ids:['rohan'],zone:'warm'}},
  ])
  expect(event).toEqual(original)
})

it.each([
  ['Please seat Meera with Ishan', 'together'],
  ['Meera and Ishan must sit together', 'together'],
  ['Meera must sit with Ishan', 'together'],
  ['Meera ko Ishan ke sath bithao', 'together'],
  ['Seat Meera and Ishan at the same table', 'together'],
  ['Keep Meera away from Ishan', 'separate'],
  ["Don’t seat Meera with Ishan", 'separate'],
  ['Meera and Ishan cannot sit together', 'separate'],
  ['Meera aur Ishan ko saath mat bithao', 'separate'],
  ['Meera ko Ishan se alag bithao', 'separate'],
  ['Separate Meera from Ishan', 'separate'],
  ['Put Meera and Ishan at different tables', 'separate'],
])('parses a required pair · %s', (text, type) => {
  expect(preview(text)[0].rule).toMatchObject({type,guest_ids:['meera','ishan']})
})

it.each([
  ['Meera needs warmth','warm'], ['Seat Meera in the neutral zone','neutral'],
  ['Meera must sit at a cold table','cold'], ['Meera ko garam table pe bithao','warm'],
  ['Meera ko thandi seat chahiye','cold'],
])('parses a required zone · %s', (text, zone) => {
  expect(preview(text)[0].rule).toMatchObject({type:'allowed_zone',guest_ids:['meera'],zone})
})

it('labels existing and repeated rules without silently adding duplicates', () => {
  const rows = preview('Asha aur Ravi ko saath bithao, aur Asha ko warm table chahiye. Seat Meera with Ishan. Keep Ishan and Meera together.')
  expect(rows.map(r => r.status)).toEqual(['Already set','Already set','New','Repeated'])
})

it('matches names with punctuation or shared prefixes and resolves duplicate names using explicit IDs', () => {
  const event = structuredClone(sample(0, 1))
  event.guests[3].display_name = 'Sam D. (Jr)'
  event.guests[4].display_name = 'Sam'
  expect(preview('Seat Sam D. (Jr) with Sam', event)[0].rule.guest_ids).toEqual(['meera','ishan'])
  event.guests[3].display_name = 'Sam'
  expect(() => preview('Seat Sam with Zara', event)).toThrow('More than one')
  expect(preview('Seat #meera with Zara', event)[0].rule.guest_ids).toEqual(['meera','zara'])
  event.guests[3].status = 'cancelled'
  expect(() => preview('Seat #meera with Zara', event)).toThrow('cancelled')
})

it('masks names in the order mentioned and handles IDs on numbered guest lists', () => {
  const lines = instructions('Keep Guest 003 and #G009 apart. Guest 004 needs a neutral table.', sample(2,1))
  expect(lines.map(l => l.text)).toEqual(['keep @1 and @2 apart','@1 needs a neutral table'])
  expect(lines[0].guests.map(g => g.id)).toEqual(['G003','G009'])
  expect(preview('Asha needs a warm table', sample(1,1))[0].rule.guest_ids).toEqual(['A'])
})

it.each([
  ['Asha prefers warmth', 'preference'],
  ['Keep Meera with Noor. Keep Asha and Ravi apart.', 'both together and separate'],
  ['Keep Asha and Asha apart.', 'different guests'],
  ['Seat Meera with Ishan. Seat Meera away from Ishan.', 'both together and separate'],
  ['Seat Meera with Ishan. Move everyone else.', 'Instruction 2'],
  ['Ravi and John together.', 'Instruction 1'],
  ['@1 and @2 together', 'guest_id'],
  ['Move Asha to W1.', 'example phrases'],
  ['Asha needs a cold seat', 'one zone'],
  ['Keep Meera with Ishan. '.repeat(9), 'eight'],
  ['x'.repeat(501), '500'],
])('rejects unsafe or unclear batches · %s', (phrase, expected) => {
  expect(() => preview(phrase)).toThrow(expected)
})

it('rejects incomplete or untyped model replies, injected assignments, and wrong cardinality', () => {
  const event = sample(0, 1)
  const lines = instructions('Seat Meera with Ishan.', event)
  for (const bad of [null, [], [{type:'move'}], [{type:'allowed_zone',zone:'cold'}],
    [{type:'separate', guest_ids:['asha','ravi']}], [{type:'together', assignments:{}}]]) {
    expect(() => proposals(event, lines, bad)).toThrow()
  }
})

it.each([
  ['Meera and Ishan need to sit together', 'together'],
  ['Meera and Ishan should be together', 'together'],
  ['Meera and Ishan must share a table', 'together'],
  ['Please, seat Meera and Ishan together.', 'together'],
  ['Meera aur Ishan ko ek saath bitha do', 'together'],
  ['Meera aur Ishan ko saath mein bithao', 'together'],
  ['Meera aur Ishan ko alag-alag bithao', 'separate'],
  ['Meera ko Ishan ke saath nahi bithana', 'separate'],
  ['Meera and Ishan must sit separately', 'separate'],
  ["Meera and Ishan shouldn't sit together", 'separate'],
  ['Meera and Ishan cannot share a table', 'separate'],
  ['Meera should not be seated with Ishan', 'separate'],
])('keeps the meaning of a common instruction · %s', (line, type) => {
  expect(preview(line)[0].rule).toMatchObject({type,guest_ids:['meera','ishan']})
})

it('keeps compound sentences in order without confusing the pair conjunction', () => {
  const rows = preview('Meera and Ishan need to sit together and Rohan requires warmth. Keep Zara and Noor apart.')
  expect(rows.map(row => row.rule.type)).toEqual(['together','allowed_zone','separate'])
})

it.each([
  ['Rohan ko garam jagah chahiye', 'warm'],
  ['Rohan ko neutral table pe bitha do', 'neutral'],
  ['Rohan must be in the warm zone', 'warm'],
])('recognizes a required zone · %s', (text, zone) => {
  expect(preview(text)[0].rule).toMatchObject({type:'allowed_zone',guest_ids:['rohan'],zone})
})

it.each([
  ['Keep Meera and Ishan apart.', {type:'together'}],
  ['Rohan needs a cold table.', {type:'allowed_zone', zone:'warm'}],
  ['Meera aur Ishan ko saath bithao.', {type:'separate'}],
])('rejects a model reply that reverses the meaning · %s', (text, intent) => {
  const event = sample(0,1)
  expect(() => proposals(event, instructions(text, event), [intent])).toThrow('wording')
})

it.each([
  'Seat Meera and Ishan at table W1.',
  'Do not put Meera and Ishan apart.',
  'Meera and Ishan might want to sit together.',
  'Meera and Ishan should not be apart.',
  'Meera aur Ishan ko alag mat bithao.',
  'Keep Meera with Ishan. Put Rohan wherever there is space.',
])('refuses to infer a hard constraint from unsupported wording · %s', text => {
  expect(() => preview(text)).toThrow()
})

it('uses IDs for duplicate aliases and an open zone in the example sentences', () => {
  const event = structuredClone(sample(0,1))
  event.guests[4].display_name = 'Meera'
  for (const table of event.tables) table.zone = 'neutral'
  expect(() => preview('Keep Meera and Zara apart', event)).toThrow('#meera or #ishan')
  const examples = examplesFor(event)!
  for (const text of Object.values(examples)) {
    expect(text).toContain('#meera')
    expect(text).toContain('#ishan')
    expect(preview(text, event)[2].rule).toMatchObject({type:'allowed_zone',zone:'neutral'})
  }
})

it('supports a full eight-rule batch in order using guest IDs', () => {
  const input = Array.from({length:8}, (_,i) => '#G00' + (i + 1) + ' needs a warm table').join('\n')
  const event = {...sample(2, 1),rules:[]}
  expect(preview(input, event).map(row => row.rule.id)).toEqual(['R01','R02','R03','R04','R05','R06','R07','R08'])
})
