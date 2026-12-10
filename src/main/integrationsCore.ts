// Turning a recap into a Notion page or Linear issues. No Electron and no network here, so it can be tested.
import { parseActionItems, ParsedItem } from './peopleCore'

export interface RecapExport {
  title: string
  created: number // ms
  when: string // "Wed 10 Dec 2026, 14:00 · 32:10"
  people: string[]
  summary: string // Markdown: Summary / Decisions / Action items
  notes: string
  lines: string[] // transcript, one line each: "[00:12] Lena Ortiz: …"
}

// ---------- Notion ----------

type Rich = { type: 'text'; text: { content: string; link?: { url: string } | null }; annotations?: { bold?: boolean } }

/** Notion allows 2000 characters per text piece; **bold** is kept. */
export function rich(text: string): Rich[] {
  const out: Rich[] = []
  const parts = text.split(/(\*\*[^*]+\*\*)/g).filter(Boolean)
  for (const p of parts) {
    const bold = /^\*\*[^*]+\*\*$/.test(p)
    const t = bold ? p.slice(2, -2) : p
    for (let i = 0; i < t.length; i += 2000) out.push({ type: 'text', text: { content: t.slice(i, i + 2000) }, ...(bold ? { annotations: { bold: true } } : {}) })
  }
  return out.length ? out : [{ type: 'text', text: { content: '' } }]
}

const block = (type: string, text: string, extra: Record<string, unknown> = {}) => ({ object: 'block', type, [type]: { rich_text: rich(text), ...extra } })

/** Markdown from the summary (headings, bullets, checkboxes, paragraphs) as Notion blocks. */
export function mdToBlocks(md: string): any[] {
  const out: any[] = []
  for (const raw of md.split('\n')) {
    const line = raw.trimEnd()
    if (!line.trim()) continue
    const h = line.match(/^(#{1,4})\s+(.*)$/)
    if (h) {
      out.push(block(h[1].length <= 2 ? 'heading_2' : 'heading_3', h[2]))
      continue
    }
    const todo = line.match(/^\s*[-*•]\s+\[([ xX])\]\s+(.*)$/)
    if (todo) {
      out.push(block('to_do', todo[2], { checked: /x/i.test(todo[1]) }))
      continue
    }
    const li = line.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)$/)
    if (li) {
      out.push(block('bulleted_list_item', li[1]))
      continue
    }
    out.push(block('paragraph', line))
  }
  return out
}

/** The page: details, summary, notes. The transcript goes in a toggle added afterwards (it can be long). */
export function notionPage(r: RecapExport): { title: string; children: any[]; transcript: any[] } {
  const children: any[] = [block('paragraph', `${r.when}${r.people.length ? ` · With ${r.people.join(', ')}` : ''}`)]
  if (r.summary.trim()) children.push(...mdToBlocks(r.summary))
  if (r.notes.trim()) {
    children.push(block('heading_2', 'Notes'))
    for (const p of r.notes.trim().split(/\n{2,}/)) children.push(block('paragraph', p))
  }
  return { title: r.title, children, transcript: r.lines.map((l) => block('paragraph', l)) }
}

/** Properties for a new page in a database: its title column, and its first date column if it has one. */
export function notionProperties(schema: Record<string, { type: string }> | null, r: RecapExport): Record<string, unknown> {
  const titleText = [{ type: 'text', text: { content: r.title.slice(0, 2000) } }]
  if (!schema) return { title: { title: titleText } }
  const props: Record<string, unknown> = {}
  const titleKey = Object.keys(schema).find((k) => schema[k].type === 'title') ?? 'Name'
  props[titleKey] = { title: titleText }
  const dateKey = Object.keys(schema).find((k) => schema[k].type === 'date')
  if (dateKey) props[dateKey] = { date: { start: new Date(r.created).toISOString() } }
  const peopleKey = Object.keys(schema).find((k) => schema[k].type === 'multi_select' && /people|attendees|participants|with|الحضور/i.test(k))
  if (peopleKey && r.people.length) props[peopleKey] = { multi_select: r.people.slice(0, 20).map((name) => ({ name: name.replace(/,/g, ' ').slice(0, 100) })) }
  return props
}

/** A title for something Notion's search returned. */
export function notionTitle(o: any): string {
  const parts = o?.object === 'database' ? o.title : Object.values(o?.properties ?? {}).find((p: any) => p?.type === 'title') ? (Object.values(o.properties).find((p: any) => p.type === 'title') as any).title : []
  return (parts ?? []).map((t: any) => t.plain_text ?? t.text?.content ?? '').join('').trim() || 'Untitled'
}

export const chunks = <T>(list: T[], n: number): T[][] => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n))

// ---------- Linear ----------

export function actionItems(r: RecapExport): ParsedItem[] {
  return parseActionItems(r.summary, r.created).filter((x) => !x.done)
}

/** The Summary section's bullets, for context in an issue. */
export function summaryBullets(md: string, max = 6): string[] {
  const lines = md.split('\n')
  const start = lines.findIndex((l) => /^#{1,4}\s*(summary|الملخص|ملخص)/i.test(l.trim()))
  const out: string[] = []
  for (let i = start + 1; i < lines.length && start >= 0; i++) {
    if (/^#{1,4}\s/.test(lines[i].trim())) break
    if (/^\s*[-*•]\s+/.test(lines[i])) out.push(lines[i].trim())
  }
  return out.slice(0, max)
}

export interface IssueInput {
  title: string
  description: string
  dueDate?: string
}

/** One issue per action item, or one issue with a checklist. */
export function linearIssues(r: RecapExport, mode: 'each' | 'one'): IssueInput[] {
  const items = actionItems(r)
  const context = [`From the call **${r.title}** (${r.when})${r.people.length ? ` with ${r.people.join(', ')}` : ''}.`, '', ...summaryBullets(r.summary)].join('\n').trim()
  if (mode === 'one') {
    const list = items.length ? items.map((x) => `- [ ] ${x.text}${x.owner ? ` — Owner: ${x.owner}` : ''}${x.due ? ` — Due: ${x.due}` : x.dueText ? ` — Due: ${x.dueText}` : ''}`) : ['- [ ] (no action items in the summary)']
    return [{ title: `Follow-ups: ${r.title}`.slice(0, 250), description: `${context}\n\n## Action items\n${list.join('\n')}` }]
  }
  return items.map((x) => ({
    title: x.text.slice(0, 250),
    description: [x.owner ? `Owner: ${x.owner}` : '', x.dueText && !x.due ? `Due: ${x.dueText}` : '', '', context].filter((l, i) => l || i > 1).join('\n').trim(),
    ...(x.due ? { dueDate: x.due } : {})
  }))
}
