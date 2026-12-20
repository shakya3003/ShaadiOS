import { expect, it } from 'vitest'
import { confirmed, guestMark, openSeats } from './domain'
import { fitSizes, layout, numberedEvent, resizeGuests, type LayoutInput } from './layout'
import { sample } from './samples'

const settings: LayoutInput = { guests: '23', seats: '8', sizes: {} }

it('suggests enough whole tables for an arbitrary guest count and allows spare seats', () => {
  const result = layout(settings)
  expect(result.issue).toBeUndefined()
  expect(result.count).toBe(3)
  expect(result.spare).toBe(1)
  expect(result.tables.map(t => t.capacity)).toEqual([8,8,8])
  const event = numberedEvent(result.guests, result.tables)
  expect(confirmed(event)).toHaveLength(23)
  expect(event.guests[0]).toEqual({id:'G001', display_name:'Guest 001', status:'confirmed'})
  expect(event.guests.at(-1)?.id).toBe('G023')
  expect(event.rules).toEqual([])
  expect(openSeats(event)).toBe(24)
  expect(event.tables[0]).toEqual({id:'T01',capacity:8,zone:'neutral',accessible_slots:0,available:true})
})

it('handles different sizes at every table and calculates the remaining seats', () => {
  const mixed = { ...settings, guests:'24', seats:'10', count:'3', sizes:{0:'6',1:'8'} }
  const result = layout(mixed)
  expect(result.tables.map(t => t.capacity)).toEqual([6,8,10])
  expect(result.issue).toBeUndefined()
  expect(result.spare).toBe(0)
  expect(layout({...mixed,guests:'26'}).issue).toContain('2 more seats')
  expect(layout({...mixed,guests:'25'}).issue).toContain('1 more seat')
})

it('creates one seat, an oversized table and the largest supported setup', () => {
  for (const [guests, seats, count] of [[1,1,1],[13,16,1],[400,8,50],[399,11,37]]) {
    const result = layout({guests:String(guests),seats:String(seats),sizes:{}})
    expect(result.issue).toBeUndefined()
    expect(result.tables).toHaveLength(count)
    const event = numberedEvent(result.guests, result.tables)
    expect(new Set(event.guests.map(g => g.id)).size).toBe(guests)
    expect(new Set(event.tables.map(t => t.id)).size).toBe(count)
    expect(openSeats(event)).toBe(count * seats)
  }
})

it.each([
  {guests:''},{guests:'0'},{guests:'401'},{guests:'5.5'},{guests:'NaN'},
  {seats:''},{seats:'-1'},{seats:'3.5'},{seats:'1e999'},
  {count:'0'},{count:'51'},{count:'1.1'},{count:'1000000000'},{count:''},
  {sizes:{1:'0'}},{sizes:{0:'2.5'}},{sizes:{2:''}},
])('blocks invalid numeric inputs %j', invalid => {
  const result = layout({...settings, ...invalid})
  expect(result.issue).toBeTruthy()
  expect(result.tables.length).toBeLessThanOrEqual(50)
})

it('reports an automatic layout beyond 50 tables and lets mixed sizes resolve it', () => {
  const small = {...settings, guests:'102', seats:'2'}
  expect(layout(small).issue).toContain('50 tables')
  const adjusted = layout({...small,count:'50', sizes:{0:'4'}})
  expect(adjusted.issue).toBeUndefined()
  expect(adjusted.spare).toBe(0)
})

it('keeps stable table IDs, zones, access and closed tables when sizing the current list', () => {
  const original = structuredClone(sample(0,6))
  original.tables[3].available = false
  original.guests[7].status = 'cancelled'
  const before = structuredClone(original)
  const result = layout({...settings,guests:'39',count:'6',sizes:{0:'13'}},original,['T01'])
  expect(result.issue).toBeUndefined()
  expect(result.guests).toBe(39)
  expect(result.tables[0]).toEqual({...original.tables[0],capacity:13})
  expect(result.tables[3]).toEqual(original.tables[3])
  expect(result.tables.slice(4).map(t => t.id)).toEqual(['T02','T03'])
  expect(result.spare).toBe(6)
  expect(original).toEqual(before)
})

it('preserves accessibility and prevents unexpected table loss for an existing venue', () => {
  const event = structuredClone(sample(0,3))
  event.tables[0].accessible_slots = 4
  expect(layout({...settings,count:'4',seats:'16',sizes:{0:'3'}},event).issue).toMatch(/W1 · Accessible slots/)
  expect(layout({...settings,count:'3',seats:'16'},event).issue).toContain('Venue')
  event.tables[0].available = false
  expect(layout({...settings,count:'4',seats:'16'},event).issue).toContain('accessible')
})

it('allows an exact fit while leaving accessible slots, closed tables and the original preview alone', () => {
  const first = layout(settings)
  expect(fitSizes(first)).toEqual({0:'8',1:'8',2:'7'})
  expect(first.tables[2].capacity).toBe(8)
  const current = structuredClone(sample(0,3))
  current.tables[3].available = false
  current.tables[2].accessible_slots = 9
  const sized = layout({...settings,guests:'40',seats:'20',count:'4'}, current)
  const trimmed = fitSizes(sized)!
  expect(trimmed).toEqual({0:'20',1:'11',2:'9'})
  expect(layout({...settings,guests:'40',seats:'20',count:'4',sizes:trimmed},current).spare).toBe(0)
  expect(fitSizes(layout({...settings,guests:'2',count:'3'}))).toBeUndefined()
  expect(fitSizes(layout({...settings,guests:'25',count:'2'}))).toBeUndefined()
})

it('grows an existing list without reusing a cancelled ID, an approved ID or a current display name', () => {
  const event = numberedEvent(3, [])
  event.guests[0].status = 'cancelled'
  event.guests[1].display_name = 'Guest 004'
  const updated = resizeGuests(event, 4, new Set(), [{...event.guests[2],id:'G005'}])!
  expect(updated.map(g=>g.id)).toEqual(['G001','G002','G003','G006','G007'])
  expect(updated[0].status).toBe('cancelled')
  expect(event.guests).toHaveLength(3)
  expect(resizeGuests(event, 401, new Set())).toBeUndefined()
})

it('only cancels specifically selected attendees, even with earlier cancellations', () => {
  const event = numberedEvent(5, [])
  event.guests[0].status = 'cancelled'
  for (const selection of [[],['G001'],['G006'],['G002','G003']]) {
    expect(resizeGuests(event,3,new Set(selection))).toBeUndefined()
  }
  const updated = resizeGuests(event,3,new Set(['G003']))!
  expect(updated.map(g=>g.status)).toEqual(['cancelled','confirmed','cancelled','confirmed','confirmed'])
  expect(event.guests[2].status).toBe('confirmed')
})

it('distinguishes numbered seats and shows the new initial when a placeholder is renamed', () => {
  const { guests } = numberedEvent(400,[])
  expect([guests[0],guests[22],guests[399]].map(guestMark)).toEqual(['1','23','400'])
  expect(guestMark({...guests[0],display_name:'Asha'})).toBe('A')
  expect(guestMark({...guests[0],display_name:'Guest of honour'})).toBe('G')
})
