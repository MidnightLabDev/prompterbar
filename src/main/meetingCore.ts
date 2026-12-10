// Matching the people invited to a meeting with your People pages. No Electron, so it can be tested.
import type { Attendee } from './icsCore'
import { norm, Person } from './peopleCore'

const emailsOf = (p: Pick<Person, 'email'>) =>
  (p.email ?? '')
    .toLowerCase()
    .split(/[\s,;]+/)
    .filter((x) => x.includes('@'))

/** "Ortiz, Lena" -> "lena ortiz"; "lena.ortiz@x.com" -> "lena ortiz". */
function nameForms(a: Attendee): string[] {
  const out = new Set<string>()
  if (a.name) {
    out.add(norm(a.name))
    const comma = a.name.match(/^\s*([^,]+),\s*(.+)$/)
    if (comma) out.add(norm(`${comma[2]} ${comma[1]}`))
    out.add(norm(a.name.replace(/\s*\(.*?\)\s*/g, ' '))) // "Lena Ortiz (Northwind)"
  }
  if (a.email) {
    const local = a.email.split('@')[0].replace(/[._-]+/g, ' ').replace(/\d+/g, '').trim()
    if (local.includes(' ')) out.add(norm(local))
  }
  out.delete('')
  return [...out]
}

/** The person an attendee is, by e-mail first, then by full name or alias. */
export function matchAttendee(a: Attendee, people: Person[]): Person | undefined {
  if (a.email) {
    const byEmail = people.find((p) => emailsOf(p).includes(a.email.toLowerCase()))
    if (byEmail) return byEmail
  }
  const forms = nameForms(a)
  if (!forms.length) return undefined
  return people.find((p) => [p.name, ...p.aliases].some((n) => forms.includes(norm(n))))
}

/** A readable name for someone on an invite: their name, or a name made from their e-mail. */
export function displayName(a: Attendee): string {
  if (a.name) {
    const comma = a.name.match(/^\s*([^,]+),\s*(.+)$/)
    return comma ? `${comma[2]} ${comma[1]}` : a.name
  }
  const local = (a.email.split('@')[0] || a.email).replace(/[._-]+/g, ' ').trim()
  return local.replace(/\b\w/g, (c) => c.toUpperCase())
}
