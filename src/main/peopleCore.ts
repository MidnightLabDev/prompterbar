// People pages: the parts that don't need Electron (matching names, reading action items).
// Kept separate so they can be tested on their own.

export interface Person {
  id: string
  name: string
  company?: string
  role?: string
  email?: string
  notes?: string
  aliases: string[]
  cadence: number // days between catch-ups, 0 = off
  lastManual?: number // ms, "talked today" pressed without a recording
  created: number
  updated: number
  voice?: { v: number[]; recapId: string; n: number; at: number }[] // voice fingerprints from calls where you named them
}

export interface ActionItem {
  id: string
  personId: string
  text: string
  owes: 'me' | 'them' // me = you owe them, them = they owe you
  due?: string // YYYY-MM-DD
  dueText?: string // what the summary said, when it couldn't be read as a date
  done: boolean
  doneAt?: number
  recapId?: string
  key?: string // recapId + line, for items read from a summary
  edited?: boolean // changed by hand, so a new summary won't remove it
  created: number
}

// ---------- Text matching ----------

/** Lower case, no Arabic diacritics or tatweel, one form of alef / ya / ta marbuta. */
export function norm(t: string): string {
  return (t || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[إأآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[.’'`"]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// Arabic often glues "and", "to", "the" etc. to the front of a name (وكريم, لكريم).
const AR_PREFIX = '(?:[وف]?[بلك]?(?:ال)?)'

/** A regex that finds a name as a whole word in normalised text. */
function wordRe(name: string): RegExp {
  const n = escapeRe(norm(name)).replace(/ /g, '\\s+')
  const arabic = /[\u0600-\u06FF]/.test(name)
  return new RegExp(`(?<![\\p{L}\\p{N}])${arabic ? AR_PREFIX : ''}${n}(?![\\p{L}\\p{N}])`, 'gu')
}

/** The names a person can be found by: full name, aliases, and the first name when it is long enough. */
export function namesOf(p: Pick<Person, 'name' | 'aliases'>): { full: string[]; first: string | null } {
  const full = [p.name, ...(p.aliases ?? [])].map((x) => x.trim()).filter((x) => norm(x).length >= 2)
  const first = p.name.trim().split(/\s+/)[0]
  const single = p.name.trim().split(/\s+/).length === 1
  return { full: [...new Set(full)], first: !single && norm(first).length >= 3 ? first : null }
}

/** How often a person is mentioned in some text, and by which name. */
export function mentions(p: Pick<Person, 'name' | 'aliases'>, text: string, raw?: string): { count: number; as: string } {
  const hay = norm(text)
  const { full, first } = namesOf(p)
  let best = { count: 0, as: '' }
  for (const n of full) {
    const c = (hay.match(wordRe(n)) ?? []).length
    if (c > best.count) best = { count: c, as: n }
  }
  // A first name on its own only counts when it is written with a capital letter (Latin) or in Arabic,
  // so "Will" or "Mark" in an ordinary sentence don't match.
  if (!best.count && first) {
    const src = raw ?? text
    const arabic = /[\u0600-\u06FF]/.test(first)
    const re = arabic ? wordRe(first) : new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(first[0].toUpperCase() + first.slice(1))}(?![\\p{L}\\p{N}])`, 'gu')
    const c = ((arabic ? hay : src).match(re) ?? []).length
    if (c) best = { count: c, as: first }
  }
  return best
}

/** True when an owner written in a summary is this person. */
export function ownerIs(p: Pick<Person, 'name' | 'aliases'>, owner: string): boolean {
  const o = norm(owner)
  if (!o) return false
  const { full, first } = namesOf(p)
  for (const n of [...full, ...(first ? [first] : [])]) {
    const nn = norm(n)
    if (o === nn || wordRe(n).test(o)) return true
  }
  return false
}

const ME = new Set(['you', 'me', 'i', 'myself', 'me (you)', 'you (me)', 'أنا', 'انا', 'أنت', 'انت', 'إنت', 'نحن'].map(norm))
export const ownerIsMe = (owner: string) => ME.has(norm(owner).replace(/[()]/g, '').trim())

// ---------- Action items in a summary ----------

export interface ParsedItem {
  text: string
  owner?: string
  due?: string // YYYY-MM-DD
  dueText?: string
  done: boolean
  line: string
}

const ACTION_HEAD = /^(#{1,4}\s*|\*\*)?\s*(action items?|actions|next steps|to-?dos?|tasks|follow[- ]?ups?|المهام|مهام|الإجراءات|إجراءات|بنود العمل|الخطوات التالية|المتابعات?)(?![\p{L}]).*$/iu
const ANY_HEAD = /^(#{1,4}\s+\S|\*\*[^*]+\*\*\s*:?\s*$)/
const OWNER = /(?:owner|assignee|assigned to|who|responsible|المسؤول|المسؤولة|المكلف|المكلفة|صاحب المهمة|من)\s*[:：]\s*/i
const DUE = /(?:due|deadline|by|when|الموعد النهائي|الموعد|موعد التسليم|الاستحقاق|بحلول|التاريخ)\s*[:：]\s*/i
const SEP = /\s+[—–|]\s+|\s+-\s+(?=(?:owner|due|المسؤول|الموعد))/i

/** Read the "Action items" section of a recap summary. */
export function parseActionItems(summary: string, created = Date.now()): ParsedItem[] {
  if (!summary) return []
  const lines = summary.split('\n')
  let start = lines.findIndex((l) => ACTION_HEAD.test(l.trim()))
  if (start < 0) return []
  const section: string[] = []
  for (let i = start + 1; i < lines.length; i++) {
    const l = lines[i].trim()
    if (ANY_HEAD.test(l) && !/^\s*[-*•]/.test(lines[i])) break
    section.push(lines[i])
  }
  const bullets = section.map((l) => l.match(/^\s*(?:[-*•]|\d+[.)])\s+(\[[ xX]\]\s+)?(.+)$/)).filter(Boolean) as RegExpMatchArray[]
  const hasBoxes = bullets.some((b) => b[1])
  const out: ParsedItem[] = []
  for (const b of bullets) {
    if (hasBoxes && !b[1]) continue // "No action items were agreed" style lines
    const body = b[2].replace(/\*\*/g, '').trim()
    const parts = body.split(SEP).map((x) => x.trim()).filter(Boolean)
    let text = ''
    let owner: string | undefined
    let dueRaw: string | undefined
    for (const part of parts) {
      if (OWNER.test(part) && part.search(OWNER) === 0) owner = part.replace(OWNER, '').trim()
      else if (DUE.test(part) && part.search(DUE) === 0) dueRaw = part.replace(DUE, '').trim()
      else text = text ? `${text} — ${part}` : part
    }
    // "(Owner: Sara, due Friday)" written inside the text
    const paren = text.match(/\(([^)]*(?:owner|due|المسؤول|الموعد)[^)]*)\)\s*$/i)
    if (paren) {
      text = text.slice(0, paren.index).trim()
      for (const bit of paren[1].split(/[,،;]/)) {
        const s = bit.trim()
        if (/^(owner|المسؤول)/i.test(s)) owner = s.replace(/^[^:：]*[:：]?\s*/, '').replace(/^(owner|المسؤول)\s*/i, '').trim()
        if (/^(due|الموعد)/i.test(s)) dueRaw = s.replace(/^(due|الموعد)\s*[:：]?\s*/i, '').trim()
      }
    }
    if (!text) continue
    const due = dueRaw ? parseDue(dueRaw, created) : undefined
    out.push({ text, owner: owner || undefined, due, dueText: dueRaw && !due ? dueRaw : undefined, done: !!b[1] && /x/i.test(b[1]), line: body })
  }
  return out
}

const pad = (n: number) => String(n).padStart(2, '0')
export const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11,
  يناير: 0, فبراير: 1, مارس: 2, أبريل: 3, ابريل: 3, مايو: 4, يونيو: 5, يوليو: 6, أغسطس: 7, اغسطس: 7, سبتمبر: 8, أكتوبر: 9, اكتوبر: 9, نوفمبر: 10, ديسمبر: 11
}
const DAYS: Record<string, number> = {
  sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6,
  الأحد: 0, الاحد: 0, الاثنين: 1, الإثنين: 1, الثلاثاء: 2, الأربعاء: 3, الاربعاء: 3, الخميس: 4, الجمعة: 5, السبت: 6
}

/** Turn "Friday", "12 Dec", "2026-12-20", "tomorrow", "next week" into a date, counted from the call. */
export function parseDue(raw: string, created = Date.now()): string | undefined {
  const t = raw.trim().toLowerCase().replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
  const base = new Date(created)
  base.setHours(12, 0, 0, 0)
  const iso = t.match(/(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (iso) return `${iso[1]}-${pad(+iso[2])}-${pad(+iso[3])}`
  const dmy = t.match(/\b(\d{1,2})[/.](\d{1,2})(?:[/.](\d{2,4}))?\b/)
  if (dmy) {
    const y = dmy[3] ? (dmy[3].length === 2 ? 2000 + +dmy[3] : +dmy[3]) : base.getFullYear()
    const d = new Date(y, +dmy[2] - 1, +dmy[1], 12)
    if (!dmy[3] && d < base) d.setFullYear(y + 1)
    return ymd(d)
  }
  for (const [name, m] of Object.entries(MONTHS)) {
    const re = new RegExp(`(?:(\\d{1,2})(?:st|nd|rd|th)?\\s+${name}[a-z]*|${name}[a-z]*\\s+(\\d{1,2})(?:st|nd|rd|th)?)(?:,?\\s+(\\d{4}))?`, 'u')
    const mm = t.match(re)
    if (mm) {
      const day = +(mm[1] ?? mm[2])
      const y = mm[3] ? +mm[3] : base.getFullYear()
      const d = new Date(y, m, day, 12)
      if (!mm[3] && d.getTime() < base.getTime() - 86400000 * 30) d.setFullYear(y + 1)
      return ymd(d)
    }
  }
  const add = (n: number) => {
    const d = new Date(base)
    d.setDate(d.getDate() + n)
    return ymd(d)
  }
  if (/\btoday\b|end of (the )?day|\beod\b|اليوم/.test(t)) return add(0)
  if (/\btomorrow\b|غدا|غداً|بكرة|بكرا/.test(t)) return add(1)
  if (/next week|الأسبوع القادم|الاسبوع القادم|الأسبوع الجاي/.test(t)) return add(7)
  if (/end of (the )?week|\beow\b|نهاية الأسبوع|نهاية الاسبوع/.test(t)) return add((5 - base.getDay() + 7) % 7 || 7)
  if (/end of (the )?month|نهاية الشهر/.test(t)) return ymd(new Date(base.getFullYear(), base.getMonth() + 1, 0, 12))
  const inDays = t.match(/in (\d+) days?/)
  if (inDays) return add(+inDays[1])
  for (const [name, d] of Object.entries(DAYS)) {
    if (new RegExp(`(?<![\\p{L}])${name}`, 'u').test(t)) return add((d - base.getDay() + 7) % 7 || 7)
  }
  return undefined
}

/** Which of a recap's action items belong on this person's page, and which way they point. */
export function itemsForPerson(
  parsed: ParsedItem[],
  person: Pick<Person, 'name' | 'aliases'>,
  linkedCount: number
): (ParsedItem & { owes: 'me' | 'them' })[] {
  const out: (ParsedItem & { owes: 'me' | 'them' })[] = []
  for (const it of parsed) {
    if (it.owner && ownerIs(person, it.owner)) out.push({ ...it, owes: 'them' })
    else if (it.owner && ownerIsMe(it.owner)) {
      // Your task: it is owed to this person when they were the only one on the call, or the task names them.
      if (linkedCount === 1 || mentions(person, it.text).count) out.push({ ...it, owes: 'me' })
    }
    // No owner given: left out, the user can add it by hand.
  }
  return out
}

export const DAY = 86400000

/** Catch-up state for a person: days since last talk and whether a catch-up is due. */
export function catchUp(p: Person, lastCall: number | undefined, now = Date.now()): { last?: number; days?: number; dueIn?: number; overdue: boolean } {
  const last = Math.max(lastCall ?? 0, p.lastManual ?? 0) || undefined
  const days = last ? Math.floor((startOfDay(now) - startOfDay(last)) / DAY) : undefined
  if (!p.cadence) return { last, days, overdue: false }
  if (days === undefined) return { last, days, dueIn: 0, overdue: true }
  const dueIn = p.cadence - days
  return { last, days, dueIn, overdue: dueIn <= 0 }
}
const startOfDay = (t: number) => {
  const d = new Date(t)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}
