import { Link2, MapPin, Unlink2 } from 'lucide-react'
import type { Guest, Rule } from '../domain'

export const labels = { together: 'Sit together', separate: 'Sit apart', allowed_zone: 'Required zone' }
const icons = { together: Link2, separate: Unlink2, allowed_zone: MapPin }

export function RuleSummary({ rule, guests }: { rule: Rule; guests: Map<string, Guest> }) {
  const Icon = icons[rule.type]
  return <>
    <span className="avatar"><Icon /></span>
    <div className="grow"><strong>{rule.type === 'allowed_zone'
      ? rule.zone === 'warm' ? 'Requires warmth' : 'Requires a ' + rule.zone + ' table'
      : labels[rule.type]}</strong>
      <p className="muted">{rule.guest_ids.map(id => guests.get(id)?.display_name + ' (' + id + ')').join(' & ')}</p>
    </div>
  </>
}
