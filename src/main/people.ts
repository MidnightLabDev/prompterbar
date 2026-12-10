// People pages: a local page per person you talk to, linked to your call recaps.
// Everything lives in <userData>/people/people.json. Nothing is uploaded.
import { app, BrowserWindow, ipcMain } from 'electron'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { join } from 'path'
import { allRecaps, read as readRecap, write as writeRecap, saveAs, Recap } from './recaps'
import { ActionItem, catchUp, itemsForPerson, mentions, norm, parseActionItems, Person, ymd } from './peopleCore'

interface Store {
  version: 1
  people: Person[]
  items: ActionItem[]
  dismissed: Record<string, string[]> // recap id -> people the user said were not on that call
  removedKeys: string[] // action items read from a summary that the user deleted
}

const dir = (): string => {
  const d = join(app.getPath('userData'), 'people')
  if (!existsSync(d)) mkdirSync(d, { recursive: true })
  return d
}
const file = (): string => join(dir(), 'people.json')

function load(): Store {
  try {
    const s = JSON.parse(readFileSync(file(), 'utf8'))
    return { version: 1, people: [], items: [], dismissed: {}, removedKeys: [], ...s }
  } catch {
    return { version: 1, people: [], items: [], dismissed: {}, removedKeys: [] }
  }
}
function store(s: Store): void {
  const tmp = file() + '.tmp'
  writeFileSync(tmp, JSON.stringify(s, null, 1))
  renameSync(tmp, file()) // never leave a half-written file behind
}

const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
const linked = (r: Recap, id: string) => (r.people ?? []).includes(id)

// ---------- Action items read from recap summaries ----------

/** Bring a person's items in line with the summaries of the calls they are linked to. Returns true if anything changed. */
function syncItems(s: Store, p: Person, recaps: Recap[]): boolean {
  let changed = false
  const removed = new Set(s.removedKeys)
  const wanted = new Set<string>()
  for (const r of recaps) {
    if (!linked(r, p.id) || !r.summary) continue
    for (const it of itemsForPerson(parseActionItems(r.summary, r.created), p, r.people!.length)) {
      const key = `${r.id}|${p.id}|${norm(it.line)}`
      wanted.add(key)
      if (removed.has(key) || s.items.some((x) => x.key === key)) continue
      s.items.push({
        id: newId('i'),
        personId: p.id,
        text: it.text,
        owes: it.owes,
        due: it.due,
        dueText: it.dueText,
        done: it.done,
        doneAt: it.done ? Date.now() : undefined,
        recapId: r.id,
        key,
        created: Date.now()
      })
      changed = true
    }
  }
  // Items from a summary that changed, or from a call this person was unlinked from, go away unless you touched them.
  const before = s.items.length
  s.items = s.items.filter((x) => x.personId !== p.id || !x.key || x.edited || x.done || wanted.has(x.key))
  return changed || s.items.length !== before
}

function syncAll(s: Store, recaps: Recap[]): void {
  let changed = false
  for (const p of s.people) changed = syncItems(s, p, recaps) || changed
  if (changed) store(s)
}

// ---------- People ----------

function summaryOf(s: Store, p: Person, recaps: Recap[]) {
  const calls = recaps.filter((r) => linked(r, p.id))
  const lastCall = calls.reduce((m, r) => Math.max(m, r.created), 0) || undefined
  const items = s.items.filter((x) => x.personId === p.id && !x.done)
  const today = ymd(new Date())
  const { voice, ...rest } = p
  return {
    ...rest,
    voices: voice?.length ?? 0,
    calls: calls.length,
    ...catchUp(p, lastCall),
    openMe: items.filter((x) => x.owes === 'me').length,
    openThem: items.filter((x) => x.owes === 'them').length,
    overdueItems: items.filter((x) => x.due && x.due < today).length
  }
}

function hay(s: Store, p: Person): string {
  return norm([p.name, ...p.aliases, p.company, p.role, p.email, p.notes, ...s.items.filter((x) => x.personId === p.id).map((x) => x.text)].join('\n'))
}

function list(q = '') {
  const s = load()
  const recaps = allRecaps()
  syncAll(s, recaps)
  const words = norm(q).split(' ').filter(Boolean)
  return s.people
    .filter((p) => !words.length || words.every((w) => hay(s, p).includes(w)))
    .map((p) => summaryOf(s, p, recaps))
    .sort((a, b) => {
      if (a.overdue !== b.overdue) return a.overdue ? -1 : 1
      if (a.overdue && b.overdue) return (a.dueIn ?? 0) - (b.dueIn ?? 0)
      if ((a.last ?? 0) !== (b.last ?? 0)) return (b.last ?? 0) - (a.last ?? 0)
      return a.name.localeCompare(b.name)
    })
}

export function personPage(id: string) {
  return get(id)
}

/** Every person (for matching meeting invites and voices). */
export function peopleAll(): Person[] {
  return load().people
}

// ---------- Voices ----------

/** Every saved voice fingerprint (from calls where you named a speaker). */
export function voiceprints(exceptRecap?: string): { personId: string; v: number[] }[] {
  return load().people.flatMap((p) => (p.voice ?? []).filter((x) => x.recapId !== exceptRecap).map((x) => ({ personId: p.id, v: x.v })))
}

/** Remembers (or forgets) that speaker n in a recap is this person. Keeps the 8 newest per person. */
export function setVoice(recapId: string, n: number, personId: string | null, v: number[] | null): void {
  const s = load()
  for (const p of s.people) if (p.voice) p.voice = p.voice.filter((x) => !(x.recapId === recapId && x.n === n))
  const p = personId ? s.people.find((x) => x.id === personId) : undefined
  if (p && v) p.voice = [...(p.voice ?? []), { v, recapId, n, at: Date.now() }].slice(-8)
  store(s)
}

function forgetVoice(personId: string): boolean {
  const s = load()
  const p = s.people.find((x) => x.id === personId)
  if (!p) return false
  delete p.voice
  store(s)
  return true
}

function get(id: string) {
  const s = load()
  const p = s.people.find((x) => x.id === id)
  if (!p) return null
  const recaps = allRecaps()
  if (syncItems(s, p, recaps)) store(s)
  const calls = recaps
    .filter((r) => linked(r, id))
    .sort((a, b) => b.created - a.created)
    .map((r) => ({ id: r.id, title: r.title, created: r.created, duration: r.duration, language: r.language, summary: r.summary, others: (r.people ?? []).filter((x) => x !== id).map((x) => s.people.find((y) => y.id === x)?.name).filter(Boolean) as string[] }))
  return { person: summaryOf(s, p, recaps), calls, items: s.items.filter((x) => x.personId === id).sort((a, b) => Number(a.done) - Number(b.done) || (a.due ?? '9').localeCompare(b.due ?? '9') || b.created - a.created) }
}

function cleanAliases(name: string, aliases: string[] = []): string[] {
  const seen = new Set([norm(name)])
  const out: string[] = []
  for (const a of aliases.map((x) => x.trim()).filter(Boolean)) {
    if (seen.has(norm(a))) continue
    seen.add(norm(a))
    out.push(a)
  }
  return out
}

export function savePerson(patch: Partial<Person> & { name?: string }): Person {
  const s = load()
  const now = Date.now()
  let p = patch.id ? s.people.find((x) => x.id === patch.id) : undefined
  if (!p) {
    const name = (patch.name ?? '').trim()
    if (!name) throw new Error('Give the person a name.')
    p = { id: newId('p'), name, aliases: [], cadence: 0, created: now, updated: now }
    s.people.push(p)
  }
  for (const k of ['name', 'company', 'role', 'email', 'notes'] as const) {
    if (patch[k] === undefined) continue
    const v = String(patch[k]).trim()
    if (k === 'name') {
      if (v) p.name = v
    } else if (k === 'notes') p.notes = String(patch.notes)
    else p[k] = v || undefined
  }
  if (patch.cadence !== undefined) p.cadence = Math.max(0, Math.round(+patch.cadence || 0))
  if (patch.lastManual !== undefined) p.lastManual = patch.lastManual || undefined
  p.aliases = cleanAliases(p.name, patch.aliases ?? p.aliases)
  p.updated = now
  store(s)
  return p
}

function removePerson(id: string): boolean {
  const s = load()
  s.people = s.people.filter((x) => x.id !== id)
  s.items = s.items.filter((x) => x.personId !== id)
  for (const k of Object.keys(s.dismissed)) s.dismissed[k] = s.dismissed[k].filter((x) => x !== id)
  store(s)
  for (const r of allRecaps()) {
    if (!linked(r, id)) continue
    r.people = r.people!.filter((x) => x !== id)
    writeRecap(r)
  }
  return true
}

/** Fold `otherId` into `keepId`: names become aliases, notes are joined, calls and items move over. */
function merge(keepId: string, otherId: string): Person | null {
  if (keepId === otherId) return null
  const s = load()
  const keep = s.people.find((x) => x.id === keepId)
  const other = s.people.find((x) => x.id === otherId)
  if (!keep || !other) return null
  keep.aliases = cleanAliases(keep.name, [...keep.aliases, other.name, ...other.aliases])
  for (const k of ['company', 'role', 'email'] as const) keep[k] = keep[k] || other[k]
  if (other.notes?.trim()) keep.notes = [keep.notes?.trim(), other.notes.trim()].filter(Boolean).join('\n\n')
  keep.cadence = keep.cadence || other.cadence
  if (other.voice?.length) keep.voice = [...(keep.voice ?? []), ...other.voice].slice(-8)
  keep.lastManual = Math.max(keep.lastManual ?? 0, other.lastManual ?? 0) || undefined
  keep.updated = Date.now()
  for (const it of s.items) if (it.personId === otherId) {
    it.personId = keepId
    if (it.key) it.key = it.key.replace(`|${otherId}|`, `|${keepId}|`)
  }
  s.removedKeys = s.removedKeys.map((k) => k.replace(`|${otherId}|`, `|${keepId}|`))
  for (const k of Object.keys(s.dismissed)) s.dismissed[k] = [...new Set(s.dismissed[k].map((x) => (x === otherId ? keepId : x)))]
  s.people = s.people.filter((x) => x.id !== otherId)
  // Drop duplicate items (same recap line came in for both people).
  const seen = new Set<string>()
  s.items = s.items.filter((x) => !x.key || (seen.has(x.key) ? false : (seen.add(x.key), true)))
  store(s)
  for (const r of allRecaps()) {
    if (!linked(r, otherId)) continue
    r.people = [...new Set(r.people!.map((x) => (x === otherId ? keepId : x)))]
    writeRecap(r)
  }
  return keep
}

// ---------- Action items ----------

function saveItem(patch: Partial<ActionItem>): ActionItem {
  const s = load()
  let it = patch.id ? s.items.find((x) => x.id === patch.id) : undefined
  if (!it) {
    if (!patch.personId || !patch.text?.trim()) throw new Error('Write what needs doing.')
    it = { id: newId('i'), personId: patch.personId, text: patch.text.trim(), owes: patch.owes === 'them' ? 'them' : 'me', done: false, created: Date.now() }
    s.items.push(it)
  }
  if (patch.text !== undefined && patch.text.trim() && patch.text.trim() !== it.text) {
    it.text = patch.text.trim()
    it.edited = true
  }
  if (patch.owes && patch.owes !== it.owes) {
    it.owes = patch.owes
    it.edited = true
  }
  if (patch.due !== undefined && patch.due !== it.due) {
    it.due = patch.due || undefined
    it.dueText = undefined
    it.edited = true
  }
  if (patch.done !== undefined && patch.done !== it.done) {
    it.done = patch.done
    it.doneAt = patch.done ? Date.now() : undefined
  }
  store(s)
  return it
}

function removeItem(id: string): boolean {
  const s = load()
  const it = s.items.find((x) => x.id === id)
  if (it?.key) s.removedKeys.push(it.key)
  s.items = s.items.filter((x) => x.id !== id)
  store(s)
  return true
}

// ---------- People on a call ----------

const recapText = (r: Recap): string => [r.title, r.notes, r.summary, ...(r.segments ?? []).map((x) => x.text)].filter(Boolean).join('\n')

/** Who is linked to this recap, and who is mentioned in it but not linked yet (to confirm with one click). */
function forRecap(recapId: string) {
  const s = load()
  const r = readRecap(recapId)
  if (!r) return { linked: [], suggestions: [] }
  const ids = r.people ?? []
  const dismissed = new Set(s.dismissed[recapId] ?? [])
  const text = recapText(r)
  const suggestions: { id: string; name: string; count: number; as: string }[] = s.people
    .filter((p) => !ids.includes(p.id) && !dismissed.has(p.id))
    .map((p) => ({ id: p.id, name: p.name, ...mentions(p, text) }))
    .filter((x) => x.count > 0)
  // People on the calendar invite come first.
  for (const pid of r.suggest ?? []) {
    if (ids.includes(pid) || dismissed.has(pid)) continue
    const p = s.people.find((x) => x.id === pid)
    if (!p) continue
    const i = suggestions.findIndex((x) => x.id === pid)
    if (i >= 0) suggestions.splice(i, 1)
    suggestions.unshift({ id: p.id, name: p.name, count: 1000, as: 'on the calendar invite' })
  }
  suggestions.sort((a, b) => b.count - a.count).splice(6)
  return { linked: ids.map((id) => s.people.find((p) => p.id === id)).filter(Boolean) as Person[], suggestions }
}

function setRecapPeople(recapId: string, ids: string[]): Recap | null {
  const r = readRecap(recapId)
  if (!r) return null
  const s = load()
  const known = new Set(s.people.map((p) => p.id))
  r.people = [...new Set(ids)].filter((id) => known.has(id))
  writeRecap(r)
  syncAll(s, allRecaps())
  return r
}

function dismiss(recapId: string, personId: string): void {
  const s = load()
  s.dismissed[recapId] = [...new Set([...(s.dismissed[recapId] ?? []), personId])]
  store(s)
}

// ---------- "Where we left off" ----------

const isAr = (t: string) => (t.match(/[\u0600-\u06FF]/g) ?? []).length > (t.match(/[a-z]/gi) ?? []).length * 0.5

/** What the AI gets for a person brief: their last few calls (summaries, or the start of the transcript) and open items. */
export function briefInput(id: string, calls = 3, perCall = 6000) {
  const g = get(id)
  if (!g) return null
  const recent = g.calls.slice(0, calls).map((c) => readRecap(c.id)).filter(Boolean) as Recap[]
  const langs = recent.map((r) => r.language || (isAr((r.summary ?? '') + (r.segments ?? []).map((x) => x.text).join(' ')) ? 'ar' : 'en'))
  const blocks = recent.map((r) => {
    const date = new Date(r.created).toISOString().slice(0, 10)
    const body = r.summary?.trim()
      ? r.summary.trim()
      : (r.segments ?? []).map((x) => `${x.speaker ? (x.speaker === 'you' ? 'You' : 'Them') + ': ' : ''}${x.text}`).join('\n').slice(0, perCall) || '(no transcript)'
    const notes = r.notes?.trim() ? `\nMy notes: ${r.notes.trim().slice(0, 1500)}` : ''
    return `### Call on ${date}: ${r.title}\n${body}${notes}`
  })
  const open = g.items.filter((x) => !x.done)
  const items = open.length
    ? open.map((x) => `- ${x.owes === 'me' ? 'I owe them' : 'They owe me'}: ${x.text}${x.due ? ` (due ${x.due})` : x.dueText ? ` (due ${x.dueText})` : ''}`).join('\n')
    : '- none'
  const p = g.person
  const who = [p.name, p.role, p.company].filter(Boolean).join(', ')
  const input = `Person: ${who}${p.aliases.length ? ` (also called ${p.aliases.join(', ')})` : ''}
${p.notes?.trim() ? `My notes about them: ${p.notes.trim().slice(0, 2000)}\n` : ''}Today: ${ymd(new Date())}

Open items:
${items}

Most recent calls, newest first:
${blocks.join('\n\n') || '(no calls yet)'}`
  return { input, language: langs[0] ?? 'auto', mixed: new Set(langs).size > 1 }
}

// ---------- IPC ----------

export function registerPeopleIpc(getWin: () => BrowserWindow | null): void {
  const safe = <T>(f: () => T) => {
    try {
      return { ok: f() }
    } catch (e: any) {
      return { error: e?.message ?? String(e) }
    }
  }
  ipcMain.handle('people-list', (_e, q: string) => list(q))
  ipcMain.handle('people-get', (_e, id: string) => get(id))
  ipcMain.handle('people-save', (_e, patch: Partial<Person>) => safe(() => savePerson(patch)))
  ipcMain.handle('people-delete', (_e, id: string) => removePerson(id))
  ipcMain.handle('people-forget-voice', (_e, id: string) => forgetVoice(id))
  ipcMain.handle('people-merge', (_e, keepId: string, otherId: string) => merge(keepId, otherId))
  ipcMain.handle('people-item-save', (_e, patch: Partial<ActionItem>) => safe(() => saveItem(patch)))
  ipcMain.handle('people-item-delete', (_e, id: string) => removeItem(id))
  ipcMain.handle('people-for-recap', (_e, recapId: string) => forRecap(recapId))
  ipcMain.handle('people-set-recap', (_e, recapId: string, ids: string[]) => setRecapPeople(recapId, ids))
  ipcMain.handle('people-dismiss', (_e, recapId: string, personId: string) => dismiss(recapId, personId))
  ipcMain.handle('people-brief-input', (_e, id: string) => briefInput(id))
  ipcMain.handle('people-save-file', (_e, name: string, text: string) => saveAs(getWin(), name, 'md', text))
}
