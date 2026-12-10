import type { ActionItem, PersonPage, PersonSummary } from './env'
import { clock } from './recorder'

// Turning a person page into text: Markdown export and the brief you get without AI.

export const CADENCES = [
  { days: 0, label: 'Off' },
  { days: 7, label: 'Every week' },
  { days: 14, label: 'Every 2 weeks' },
  { days: 28, label: 'Every 4 weeks' },
  { days: 30, label: 'Every month' },
  { days: 91, label: 'Every 3 months' }
]
export const cadenceLabel = (d: number) => CADENCES.find((c) => c.days === d)?.label ?? `Every ${d} days`

export function lastTalked(p: Pick<PersonSummary, 'days'>): string {
  if (p.days === undefined) return 'Not talked yet'
  if (p.days <= 0) return 'Last talked today'
  if (p.days === 1) return 'Last talked yesterday'
  return `Last talked ${p.days} days ago`
}

export function catchUpLine(p: Pick<PersonSummary, 'cadence' | 'dueIn' | 'overdue' | 'days'>): string {
  if (!p.cadence) return ''
  if (p.days === undefined) return 'Catch-up due'
  if (p.overdue) return p.dueIn === 0 ? 'Catch-up due today' : `Catch-up overdue by ${-(p.dueIn ?? 0)} day${p.dueIn === -1 ? '' : 's'}`
  return `Next catch-up in ${p.dueIn} day${p.dueIn === 1 ? '' : 's'}`
}

const pad = (n: number) => String(n).padStart(2, '0')
export const today = () => {
  const d = new Date()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
export const isOverdue = (it: ActionItem) => !it.done && !!it.due && it.due < today()

export function shortDate(ms: number): string {
  return new Date(ms).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}
export function dueLabel(it: ActionItem): string {
  if (it.due) return new Date(it.due + 'T12:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })
  return it.dueText ?? ''
}

function itemLine(it: ActionItem): string {
  const due = dueLabel(it)
  return `- [${it.done ? 'x' : ' '}] ${it.text}${due ? ` — Due: ${due}` : ''}${isOverdue(it) ? ' (overdue)' : ''}`
}

export function personToMarkdown(g: PersonPage): string {
  const p = g.person
  const out = [`# ${p.name}`, '']
  const meta = [p.role, p.company].filter(Boolean).join(', ')
  if (meta) out.push(meta, '')
  if (p.email) out.push(`Email: ${p.email}`, '')
  if (p.aliases.length) out.push(`Also called: ${p.aliases.join(', ')}`, '')
  out.push(`_${lastTalked(p)}${p.cadence ? ` · Catch-up: ${cadenceLabel(p.cadence).toLowerCase()}` : ''}_`, '')
  if (p.notes?.trim()) out.push('## Notes', '', p.notes.trim(), '')
  const me = g.items.filter((x) => x.owes === 'me')
  const them = g.items.filter((x) => x.owes === 'them')
  if (me.length) out.push('## You owe them', '', ...me.map(itemLine), '')
  if (them.length) out.push('## They owe you', '', ...them.map(itemLine), '')
  if (g.calls.length) {
    out.push('## Calls', '')
    for (const c of g.calls) out.push(`- ${shortDate(c.created)} · ${c.title} · ${clock(c.duration)}`)
    out.push('')
  }
  return out.join('\n')
}

/** The first few lines of a recap summary's "Summary" section (or of the whole thing). */
export function summaryExcerpt(md: string, max = 420): string {
  const lines = md.split('\n')
  const start = lines.findIndex((l) => /^#{1,4}\s*(summary|الملخص|ملخص)/i.test(l.trim()))
  const body: string[] = []
  for (let i = start + 1; i < lines.length; i++) {
    if (start >= 0 && /^#{1,4}\s/.test(lines[i].trim())) break
    if (lines[i].trim()) body.push(lines[i].trim())
  }
  const text = body.join('\n')
  return text.length > max ? text.slice(0, max).replace(/\s+\S*$/, '') + '…' : text
}

/** "Where we left off" without AI: last call, a bit of its summary, and what is still open. */
export function plainBrief(g: PersonPage): string {
  const last = g.calls[0]
  const out = ['## Where we left off', '']
  if (!last) out.push('- No calls linked yet.')
  else {
    out.push(`- Last call: **${last.title}**, ${shortDate(last.created)} (${clock(last.duration)})`)
    if (last.summary) out.push('', summaryExcerpt(last.summary))
    else out.push('- That call has no summary yet.')
  }
  const open = g.items.filter((x) => !x.done).sort((a, b) => Number(isOverdue(b)) - Number(isOverdue(a)))
  out.push('', '## Open items', '')
  if (!open.length) out.push('- Nothing open.')
  for (const it of open) out.push(`- ${it.owes === 'me' ? 'You owe them' : 'They owe you'}: ${it.text}${dueLabel(it) ? ` — Due: ${dueLabel(it)}` : ''}${isOverdue(it) ? ' (overdue)' : ''}`)
  return out.join('\n')
}
