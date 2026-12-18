import { useState } from 'react'
import { Accessibility, Search, Snowflake, Sun, Wind, X } from 'lucide-react'
import sample from '../../fixtures/eight-guests.json'
import { ApiStatus } from './components/ApiStatus'

const assignments: Record<string, string> = sample.previous_assignments
const tables = sample.tables.map(table => ({
  ...table,
  guests: sample.guests.filter(guest => assignments[guest.id] === table.id),
}))
const capacity = tables.reduce((sum, table) => sum + table.capacity, 0)

export default function App() {
  const [search, setSearch] = useState('')
  const query = search.trim().toLowerCase()
  const matches = (name: string) => name.toLowerCase().includes(query)
  const visible = tables.filter(table => !query || table.guests.some(g => matches(g.display_name)))

  return (
    <>
      <header className="border-b border-stone-300/60">
        <div className="page flex items-center justify-between py-5">
          <div className="flex items-center gap-2 font-display text-[25px] font-semibold tracking-tight text-wine">
            <img src="/marigold.svg" width="37" height="37" alt="" />
            ShaadiOS
          </div>
          <ApiStatus />
        </div>
      </header>
      <main className="page py-10 md:py-16">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="mb-3 text-xs font-bold uppercase tracking-[.17em] text-wine">Sample wedding</p>
            <h1 className="font-display text-5xl tracking-tight md:text-6xl">Seating plan</h1>
            <p className="mt-4 text-stone-600">
              {sample.guests.length} guests &nbsp;·&nbsp; {tables.length} tables &nbsp;·&nbsp; {capacity - sample.guests.length} open seats
            </p>
          </div>
          <label className="flex w-full items-center gap-3 rounded-full border border-stone-300 bg-white px-4 py-3 text-stone-500 focus-within:ring-2 focus-within:ring-wine sm:w-72">
            <Search size={19} aria-hidden />
            <input value={search} onChange={e => setSearch(e.target.value)}
              className="min-w-0 flex-1 text-stone-900 outline-none" aria-label="Find a guest" placeholder="Find a guest" />
            {search && <button type="button" onClick={() => setSearch('')} aria-label="Clear search"><X size={18} /></button>}
          </label>
        </div>
        <section aria-label="Tables" className="grid gap-5 md:grid-cols-3">
          {visible.map(table => {
            const ZoneIcon = table.zone === 'warm' ? Sun : table.zone === 'cold' ? Snowflake : Wind
            return (
              <article key={table.id} className="overflow-hidden rounded-2xl border border-stone-300/70 bg-white">
                <div className={`zone ${table.zone} flex items-center justify-between gap-2 p-5`}>
                  <h2 className="font-display text-2xl">Table {table.id}</h2>
                  <span className="flex items-center gap-1.5 text-sm font-semibold capitalize"><ZoneIcon size={17} aria-hidden />{table.zone}</span>
                </div>
                <ul className="divide-y divide-stone-100 px-5">
                  {Array.from({ length: table.capacity }, (_, i) => {
                    const guest = table.guests[i]
                    return (
                      <li key={guest?.id ?? i} className="flex h-16 items-center gap-3">
                        {guest ? (
                          <>
                            <span aria-hidden className="grid size-8 place-items-center rounded-full bg-stone-100 text-sm text-stone-600">{guest.display_name[0]}</span>
                            <span className={query && matches(guest.display_name) ? 'rounded bg-amber-100 px-1 font-semibold' : ''}>{guest.display_name}</span>
                            {guest.requires_accessible && <Accessibility className="ml-auto text-stone-500" size={18} aria-label="Requires accessible seating" />}
                          </>
                        ) : (
                          <>
                            <span className="size-8 rounded-full border border-dashed border-stone-300" />
                            <span className="text-sm text-stone-500">Open seat</span>
                          </>
                        )}
                      </li>
                    )
                  })}
                </ul>
                <p className="border-t border-stone-200 px-5 py-3.5 text-sm text-stone-600">
                  {table.guests.length} of {table.capacity} seats occupied
                </p>
              </article>
            )
          })}
        </section>
        {!visible.length && <p role="status" className="border-y border-stone-200 py-10">No guest matches “{search}”.</p>}
        <p className="mt-6 text-sm text-stone-500">Read-only preview with synthetic guests and a fixed seating plan.</p>
      </main>
    </>
  )
}
