// Your next meeting, from private calendar links (Google "Secret address in iCal format",
// Outlook "Publish calendar" ICS link). No sign-in: the link itself is the key, so it is
// encrypted with the system keychain. The calendar is fetched every 15 minutes and when you
// press refresh; a copy is kept (also encrypted) so it still works offline.
import { app, BrowserWindow, ipcMain, net, powerMonitor } from 'electron'
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'fs'
import { join } from 'path'
import { decrypt, encrypt } from './secure'
import { Calendar, occurrences, Occurrence, parseIcs, plainDescription } from './icsCore'
import { displayName, matchAttendee } from './meetingCore'
import { briefInput, peopleAll, personPage, savePerson } from './people'

interface Link {
  id: string
  label: string
  url: string // encrypted
  added: number
  fetchedAt?: number
  error?: string
  name?: string // the calendar's own name, from the feed
}

const dir = (): string => {
  const d = join(app.getPath('userData'), 'calendar')
  if (!existsSync(d)) mkdirSync(d, { recursive: true })
  return d
}
const file = (): string => join(dir(), 'links.json')
const cacheFile = (id: string): string => join(dir(), `${id.replace(/[^\w-]/g, '')}.cache`)

function loadLinks(): Link[] {
  try {
    return JSON.parse(readFileSync(file(), 'utf8')).links ?? []
  } catch {
    return []
  }
}
function storeLinks(links: Link[]): void {
  const tmp = file() + '.tmp'
  writeFileSync(tmp, JSON.stringify({ links }, null, 1))
  renameSync(tmp, file())
}

/** webcal:// links are https underneath. Only web links are accepted. */
export function normaliseUrl(raw: string): string {
  const u = raw.trim().replace(/^webcals?:\/\//i, 'https://')
  if (!/^https?:\/\/[^\s]+$/i.test(u)) throw new Error('That does not look like a calendar link. It should start with https:// or webcal://')
  return u
}

const parsed = new Map<string, Calendar>()

function readCache(id: string): Calendar | null {
  if (parsed.has(id)) return parsed.get(id)!
  try {
    const text = decrypt(readFileSync(cacheFile(id), 'utf8'))
    if (!text) return null
    const c = parseIcs(text)
    parsed.set(id, c)
    return c
  } catch {
    return null
  }
}

async function fetchIcs(url: string): Promise<string> {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), 30000)
  try {
    const res = await net.fetch(url, { signal: ctl.signal, headers: { accept: 'text/calendar, */*' } })
    if (res.status === 401 || res.status === 403 || res.status === 404) throw new Error('The calendar link was refused. It may have been reset; copy it again.')
    if (!res.ok) throw new Error(`The calendar service answered ${res.status}.`)
    const text = await res.text()
    if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error('That link did not return a calendar. Use the private iCal / ICS link, not the web page link.')
    return text
  } catch (e: any) {
    if (ctl.signal.aborted) throw new Error('The calendar took too long to answer.')
    throw e
  } finally {
    clearTimeout(t)
  }
}

let refreshing: Promise<void> | null = null

async function refreshAll(getWin: () => BrowserWindow | null): Promise<void> {
  if (refreshing) return refreshing
  refreshing = (async () => {
    const links = loadLinks()
    await Promise.all(
      links.map(async (l) => {
        try {
          const text = await fetchIcs(decrypt(l.url))
          const c = parseIcs(text)
          writeFileSync(cacheFile(l.id), encrypt(text))
          parsed.set(l.id, c)
          l.fetchedAt = Date.now()
          l.name = c.name || l.name
          delete l.error
        } catch (e: any) {
          l.error = e?.message ?? String(e)
        }
      })
    )
    // Keep changes made while fetching (a link added or removed meanwhile).
    const now = loadLinks()
    for (const l of now) {
      const got = links.find((x) => x.id === l.id)
      if (got) Object.assign(l, { fetchedAt: got.fetchedAt, error: got.error, name: got.name })
    }
    storeLinks(now)
    getWin()?.webContents.send('cal-updated')
  })()
  try {
    await refreshing
  } finally {
    refreshing = null
  }
}

export interface MeetingAttendee {
  name: string
  email: string
  organizer?: boolean
  personId?: string
  personName?: string
}
export interface Meeting {
  key: string
  title: string
  start: number
  end: number
  location: string
  description: string
  join?: { url: string; service: string }
  attendees: MeetingAttendee[]
  calendar: string
}

function toMeeting(o: Occurrence, calendar: string, people = peopleAll()): Meeting {
  return {
    key: o.key,
    title: o.title,
    start: o.start,
    end: o.end,
    location: o.location,
    description: plainDescription(o.description).slice(0, 4000),
    join: o.join,
    calendar,
    attendees: o.attendees.map((a) => {
      const p = matchAttendee(a, people)
      return { name: displayName(a), email: a.email, organizer: a.organizer, personId: p?.id, personName: p?.name }
    })
  }
}

/** Meetings from now (including ones already running) up to a week ahead. */
export function upcoming(now = Date.now(), days = 8): Meeting[] {
  const people = peopleAll()
  const out: Meeting[] = []
  for (const l of loadLinks()) {
    const c = readCache(l.id)
    if (!c) continue
    for (const o of occurrences([c], now, now + days * 86400000)) out.push(toMeeting(o, l.label || c.name, people))
  }
  // The same meeting can be on two calendars you added; keep one.
  const seen = new Set<string>()
  return out
    .sort((a, b) => a.start - b.start)
    .filter((m) => {
      const k = `${m.title}|${m.start}`
      if (seen.has(k)) return false
      seen.add(k)
      return true
    })
    .slice(0, 80)
}

/** The meeting running now (or starting in the next 10 minutes), for naming a new recording. */
export function currentMeeting(now = Date.now()): Meeting | null {
  return upcoming(now - 10 * 60000, 1).find((m) => m.start - 10 * 60000 <= now && m.end > now) ?? null
}

function find(key: string): Meeting | null {
  return upcoming(Date.now() - 86400000, 9).find((m) => m.key === key) ?? null
}

const excerpt = (md: string, max = 500) => {
  const lines = md.split('\n')
  const start = lines.findIndex((l) => /^#{1,4}\s*(summary|الملخص|ملخص)/i.test(l.trim()))
  const body: string[] = []
  for (let i = start + 1; i < lines.length; i++) {
    if (start >= 0 && /^#{1,4}\s/.test(lines[i].trim())) break
    if (lines[i].trim()) body.push(lines[i].trim())
  }
  const t = body.join('\n')
  return t.length > max ? t.slice(0, max).replace(/\s+\S*$/, '') + '…' : t
}

/** What talking points are made from: the invite, and for each person on it their open items and last calls. */
function talkingInput(key: string): { input: string; plain: string; language: string } | null {
  const m = find(key)
  if (!m) return null
  const when = new Date(m.start).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  const known = m.attendees.filter((a) => a.personId)
  const others = m.attendees.filter((a) => !a.personId).map((a) => a.name)
  const blocks: string[] = []
  const plain: string[] = [`## ${m.title}`, '', `- ${when}${m.join ? ` · ${m.join.service}` : ''}`]
  let language = 'auto'
  for (const a of known) {
    const b = briefInput(a.personId!, 2, 3000)
    if (!b) continue
    if (language === 'auto' && b.language) language = b.language
    blocks.push(`=== ${a.personName} ===\n${b.input}`)
  }
  const input = `Meeting: ${m.title}
When: ${when}
People on the invite: ${m.attendees.map((a) => a.name).join(', ') || '(none listed)'}
${m.description ? `Invite description:\n"""\n${m.description.slice(0, 2500)}\n"""\n` : ''}
${blocks.length ? `What I know about the people I have pages for:\n\n${blocks.join('\n\n')}` : 'I have no notes or past calls with these people.'}`

  // Without AI: the agenda, then each person's open items and the gist of the last call.
  if (m.description) plain.push('', '## From the invite', '', m.description.split('\n').filter((l) => l.trim()).slice(0, 8).join('\n'))
  for (const a of known) {
    const g = personPage(a.personId!)
    if (!g) continue
    plain.push('', `## ${a.personName}`, '')
    const open = g.items.filter((x) => !x.done)
    if (open.length) plain.push(...open.map((x) => `- ${x.owes === 'me' ? 'You owe them' : 'They owe you'}: ${x.text}${x.due ? ` (due ${x.due})` : x.dueText ? ` (due ${x.dueText})` : ''}`))
    else plain.push('- Nothing open.')
    const last = g.calls[0]
    if (last) plain.push('', `Last call: **${last.title}** (${new Date(last.created).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })})`, last.summary ? excerpt(last.summary) : 'No summary yet.')
  }
  if (others.length) plain.push('', `Not in your People yet: ${others.join(', ')}`)
  return { input, plain: plain.join('\n'), language }
}

let timer: NodeJS.Timeout | null = null

export function registerCalendarIpc(getWin: () => BrowserWindow | null): void {
  const publicLinks = () => loadLinks().map(({ url, ...rest }) => ({ ...rest, host: (() => { try { return new URL(decrypt(url)).host } catch { return '' } })() }))
  ipcMain.handle('cal-links', () => publicLinks())
  ipcMain.handle('cal-add', async (_e, raw: string, label: string) => {
    try {
      const url = normaliseUrl(raw)
      const text = await fetchIcs(url)
      const c = parseIcs(text)
      const links = loadLinks()
      if (links.some((l) => decrypt(l.url) === url)) throw new Error('That calendar is already added.')
      const id = `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
      writeFileSync(cacheFile(id), encrypt(text))
      parsed.set(id, c)
      links.push({ id, label: label.trim() || c.name || new URL(url).host, url: encrypt(url), added: Date.now(), fetchedAt: Date.now(), name: c.name })
      storeLinks(links)
      getWin()?.webContents.send('cal-updated')
      return { ok: publicLinks(), events: c.events.length }
    } catch (e: any) {
      return { error: e?.message ?? String(e) }
    }
  })
  ipcMain.handle('cal-remove', (_e, id: string) => {
    storeLinks(loadLinks().filter((l) => l.id !== id))
    rmSync(cacheFile(id), { force: true })
    parsed.delete(id)
    getWin()?.webContents.send('cal-updated')
    return publicLinks()
  })
  ipcMain.handle('cal-refresh', async () => {
    await refreshAll(getWin)
    return publicLinks()
  })
  ipcMain.handle('cal-upcoming', () => upcoming())
  ipcMain.handle('cal-current', () => currentMeeting())
  ipcMain.handle('cal-talking-input', (_e, key: string) => talkingInput(key))
  ipcMain.handle('cal-add-person', (_e, name: string, email: string) => {
    try {
      return { ok: savePerson({ name, email }) }
    } catch (e: any) {
      return { error: e?.message ?? String(e) }
    }
  })

  // Fetch now, then every 15 minutes, and after the computer wakes up.
  const tick = () => {
    if (loadLinks().length) refreshAll(getWin).catch(() => {})
  }
  setTimeout(tick, 5000)
  timer = setInterval(tick, 15 * 60000)
  powerMonitor.on('resume', () => setTimeout(tick, 10000))
  app.on('before-quit', () => timer && clearInterval(timer))
}
