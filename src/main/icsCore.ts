// Reading calendar files (iCalendar / ICS), without Electron, so it can be tested on its own.
// Handles what Google Calendar and Outlook put in their private "secret address" feeds:
// time zones (IANA names, Windows names and VTIMEZONE blocks), repeating events (DAILY, WEEKLY,
// MONTHLY, YEARLY with INTERVAL, COUNT, UNTIL, BYDAY, BYMONTHDAY, BYMONTH, BYSETPOS), EXDATE,
// RDATE, moved or cancelled single occurrences (RECURRENCE-ID). All-day events are skipped.

export interface Attendee {
  name: string
  email: string
  organizer?: boolean
  declined?: boolean
}

export interface IcsEvent {
  uid: string
  title: string
  description: string
  location: string
  url: string
  start: number // ms, first occurrence
  end: number
  allDay: boolean
  cancelled: boolean
  attendees: Attendee[]
  recurrenceId?: number // ms: this is a moved/changed copy of one occurrence
  rrule?: string
  exdates: number[]
  rdates: number[]
  extra: string // other text that can hold a join link (X- properties)
  // How the start is written, so repeats keep the same wall-clock time across daylight-saving changes.
  wall: Wall
  zone: Zone
}

export interface Occurrence {
  key: string // uid + start, stable per occurrence
  uid: string
  title: string
  description: string
  location: string
  start: number
  end: number
  attendees: Attendee[]
  join?: { url: string; service: string }
}

export interface Calendar {
  name: string
  owner: string // e-mail of the calendar's owner when the feed says it (Google puts it in X-WR-CALNAME)
  events: IcsEvent[]
}

interface Wall {
  y: number
  m: number // 1-12
  d: number
  h: number
  mi: number
  s: number
}

/** How to turn a wall-clock time into a moment: UTC, an IANA zone, a fixed offset/rules from VTIMEZONE, or the computer's own zone. */
export type Zone = { kind: 'utc' } | { kind: 'iana'; tz: string } | { kind: 'vtz'; def: VTimezone } | { kind: 'local' }

interface Observance {
  start: Wall
  offsetFrom: number // minutes
  offsetTo: number
  rrule?: string
  rdates: Wall[]
}
interface VTimezone {
  id: string
  observances: Observance[]
}

// ---------- Reading lines ----------

interface Prop {
  name: string
  params: Record<string, string>
  value: string
}

function unfold(text: string): string[] {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').replace(/\n[ \t]/g, '').split('\n')
}

function parseLine(line: string): Prop | null {
  let i = 0
  let inQuote = false
  let colon = -1
  for (; i < line.length; i++) {
    const c = line[i]
    if (c === '"') inQuote = !inQuote
    else if (c === ':' && !inQuote) {
      colon = i
      break
    }
  }
  if (colon < 0) return null
  const head = line.slice(0, colon)
  const value = line.slice(colon + 1)
  const parts: string[] = []
  let cur = ''
  inQuote = false
  for (const c of head) {
    if (c === '"') inQuote = !inQuote
    if (c === ';' && !inQuote) {
      parts.push(cur)
      cur = ''
    } else cur += c
  }
  parts.push(cur)
  const params: Record<string, string> = {}
  for (const p of parts.slice(1)) {
    const eq = p.indexOf('=')
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '')
  }
  return { name: parts[0].toUpperCase(), params, value }
}

export function unescapeText(v: string): string {
  return v.replace(/\\([\\;,nN])/g, (_m, c) => (c === 'n' || c === 'N' ? '\n' : c))
}

// ---------- Dates and zones ----------

const pad = (n: number, w = 2) => String(n).padStart(w, '0')

function parseWall(v: string): { wall: Wall; dateOnly: boolean; utc: boolean } | null {
  const m = v.trim().match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/)
  if (!m) return null
  return {
    wall: { y: +m[1], m: +m[2], d: +m[3], h: +(m[4] ?? 0), mi: +(m[5] ?? 0), s: +(m[6] ?? 0) },
    dateOnly: !m[4],
    utc: !!m[7]
  }
}

const wallMs = (w: Wall) => Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi, w.s)
function wallOf(ms: number): Wall {
  const d = new Date(ms)
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate(), h: d.getUTCHours(), mi: d.getUTCMinutes(), s: d.getUTCSeconds() }
}

const fmtCache = new Map<string, Intl.DateTimeFormat>()
function ianaOk(tz: string): boolean {
  try {
    zoneFmt(tz)
    return true
  } catch {
    return false
  }
}
function zoneFmt(tz: string): Intl.DateTimeFormat {
  let f = fmtCache.get(tz)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' })
    fmtCache.set(tz, f)
  }
  return f
}
/** Minutes the zone is ahead of UTC at a moment. */
export function ianaOffset(tz: string, ms: number): number {
  const parts: Record<string, number> = {}
  for (const p of zoneFmt(tz).formatToParts(new Date(ms))) if (p.type !== 'literal') parts[p.type] = +p.value
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour % 24, parts.minute, parts.second)
  return Math.round((asUtc - Math.floor(ms / 1000) * 1000) / 60000)
}

/** The offset (minutes) a VTIMEZONE block gives at a moment: the most recent change before it. */
function vtzOffset(def: VTimezone, ms: number): number {
  let best: { at: number; to: number } | null = null
  let earliest: { at: number; from: number } | null = null
  const year = new Date(ms).getUTCFullYear()
  for (const o of def.observances) {
    const starts: Wall[] = [o.start, ...o.rdates]
    if (o.rrule) {
      // Changes happen yearly; look at last year and this year.
      for (const w of expandWalls(o.start, o.rrule, Date.UTC(year - 1, 0, 1), Date.UTC(year + 1, 0, 1), 10)) starts.push(w)
    }
    for (const w of starts) {
      const at = wallMs(w) - o.offsetFrom * 60000 // local time written in the "from" offset
      if (at <= ms && (!best || at > best.at)) best = { at, to: o.offsetTo }
      if (!earliest || at < earliest.at) earliest = { at, from: o.offsetFrom }
    }
  }
  if (best) return best.to
  return earliest ? earliest.from : 0
}

function offsetAt(zone: Zone, ms: number): number {
  if (zone.kind === 'utc') return 0
  if (zone.kind === 'iana') return ianaOffset(zone.tz, ms)
  if (zone.kind === 'vtz') return vtzOffset(zone.def, ms)
  return -new Date(ms).getTimezoneOffset()
}

/** The moment a wall-clock time happens in a zone (the later choice when clocks go back, shifted when clocks skip it). */
export function toMs(w: Wall, zone: Zone): number {
  const guess = wallMs(w)
  if (zone.kind === 'utc') return guess
  if (zone.kind === 'local') return new Date(w.y, w.m - 1, w.d, w.h, w.mi, w.s).getTime()
  const o1 = offsetAt(zone, guess)
  let ms = guess - o1 * 60000
  const o2 = offsetAt(zone, ms)
  if (o2 !== o1) ms = guess - o2 * 60000
  return ms
}

// Outlook writes Windows zone names. The common ones, mapped to IANA names.
const WINDOWS_ZONES: Record<string, string> = {
  'Dateline Standard Time': 'Etc/GMT+12',
  'Hawaiian Standard Time': 'Pacific/Honolulu',
  'Alaskan Standard Time': 'America/Anchorage',
  'Pacific Standard Time': 'America/Los_Angeles',
  'Mountain Standard Time': 'America/Denver',
  'US Mountain Standard Time': 'America/Phoenix',
  'Central Standard Time': 'America/Chicago',
  'Central America Standard Time': 'America/Guatemala',
  'Eastern Standard Time': 'America/New_York',
  'Atlantic Standard Time': 'America/Halifax',
  'SA Pacific Standard Time': 'America/Bogota',
  'E. South America Standard Time': 'America/Sao_Paulo',
  'Argentina Standard Time': 'America/Argentina/Buenos_Aires',
  'UTC': 'UTC',
  'Coordinated Universal Time': 'UTC',
  'GMT Standard Time': 'Europe/London',
  'Greenwich Standard Time': 'Atlantic/Reykjavik',
  'W. Europe Standard Time': 'Europe/Berlin',
  'Romance Standard Time': 'Europe/Paris',
  'Central Europe Standard Time': 'Europe/Budapest',
  'Central European Standard Time': 'Europe/Warsaw',
  'GTB Standard Time': 'Europe/Bucharest',
  'E. Europe Standard Time': 'Europe/Chisinau',
  'FLE Standard Time': 'Europe/Kiev',
  'Turkey Standard Time': 'Europe/Istanbul',
  'Israel Standard Time': 'Asia/Jerusalem',
  'Egypt Standard Time': 'Africa/Cairo',
  'South Africa Standard Time': 'Africa/Johannesburg',
  'W. Central Africa Standard Time': 'Africa/Lagos',
  'E. Africa Standard Time': 'Africa/Nairobi',
  'Morocco Standard Time': 'Africa/Casablanca',
  'Jordan Standard Time': 'Asia/Amman',
  'Middle East Standard Time': 'Asia/Beirut',
  'Syria Standard Time': 'Asia/Damascus',
  'Arabic Standard Time': 'Asia/Baghdad',
  'Arab Standard Time': 'Asia/Riyadh',
  'Arabian Standard Time': 'Asia/Dubai',
  'Iran Standard Time': 'Asia/Tehran',
  'Russian Standard Time': 'Europe/Moscow',
  'Pakistan Standard Time': 'Asia/Karachi',
  'India Standard Time': 'Asia/Kolkata',
  'Nepal Standard Time': 'Asia/Kathmandu',
  'Bangladesh Standard Time': 'Asia/Dhaka',
  'SE Asia Standard Time': 'Asia/Bangkok',
  'China Standard Time': 'Asia/Shanghai',
  'Singapore Standard Time': 'Asia/Singapore',
  'Taipei Standard Time': 'Asia/Taipei',
  'Tokyo Standard Time': 'Asia/Tokyo',
  'Korea Standard Time': 'Asia/Seoul',
  'AUS Eastern Standard Time': 'Australia/Sydney',
  'E. Australia Standard Time': 'Australia/Brisbane',
  'W. Australia Standard Time': 'Australia/Perth',
  'Cen. Australia Standard Time': 'Australia/Adelaide',
  'New Zealand Standard Time': 'Pacific/Auckland'
}

function resolveZone(tzid: string | undefined, vtz: Map<string, VTimezone>): Zone {
  if (!tzid) return { kind: 'local' }
  const id = tzid.trim()
  if (/^(utc|gmt|z|etc\/utc)$/i.test(id)) return { kind: 'utc' }
  if (ianaOk(id)) return { kind: 'iana', tz: id }
  if (WINDOWS_ZONES[id]) return { kind: 'iana', tz: WINDOWS_ZONES[id] }
  // "/mozilla.org/20050126_1/Europe/Berlin" and similar: try the end of the path.
  const tail = id.split('/').filter(Boolean)
  for (let n = 3; n >= 1; n--) {
    const t = tail.slice(-n).join('/')
    if (t.includes('/') && ianaOk(t)) return { kind: 'iana', tz: t }
  }
  const def = vtz.get(id)
  if (def && def.observances.length) return { kind: 'vtz', def }
  return { kind: 'local' }
}

// ---------- Repeat rules ----------

const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']

export function parseRule(rule: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const part of rule.split(';')) {
    const eq = part.indexOf('=')
    if (eq > 0) out[part.slice(0, eq).toUpperCase()] = part.slice(eq + 1)
  }
  return out
}

const daysInMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate()
const weekday = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).getUTCDay()

/** Days of one month that match BYDAY items such as MO, 2TU, -1FR. */
function monthByDay(y: number, m: number, byday: string[]): number[] {
  const n = daysInMonth(y, m)
  const out = new Set<number>()
  for (const item of byday) {
    const mm = item.match(/^([+-]?\d+)?([A-Z]{2})$/)
    if (!mm) continue
    const wd = DAYS.indexOf(mm[2])
    if (wd < 0) continue
    const all: number[] = []
    for (let d = 1; d <= n; d++) if (weekday(y, m, d) === wd) all.push(d)
    if (!mm[1]) all.forEach((d) => out.add(d))
    else {
      const k = +mm[1]
      const pick = k > 0 ? all[k - 1] : all[all.length + k]
      if (pick) out.add(pick)
    }
  }
  return [...out].sort((a, b) => a - b)
}

function monthDays(y: number, m: number, bymonthday: number[]): number[] {
  const n = daysInMonth(y, m)
  return bymonthday.map((d) => (d < 0 ? n + d + 1 : d)).filter((d) => d >= 1 && d <= n)
}

function applySetPos<T>(list: T[], setpos: number[]): T[] {
  if (!setpos.length) return list
  const out: T[] = []
  for (const p of setpos) {
    const v = p > 0 ? list[p - 1] : list[list.length + p]
    if (v !== undefined && !out.includes(v)) out.push(v)
  }
  return out
}

/**
 * The wall-clock times a rule produces, in order, from the first one (`start`) until `to` (ms of wall time
 * read as UTC, a loose bound) or COUNT/UNTIL. `untilMs` is checked by the caller once times are converted.
 * Keeps going from the very start so COUNT is right; stops after a safe number of steps.
 */
export function expandWalls(start: Wall, rule: string, from: number, to: number, maxOut = 2000, untilCheck?: (w: Wall) => boolean): Wall[] {
  const r = parseRule(rule)
  const freq = r.FREQ
  const interval = Math.max(1, +(r.INTERVAL ?? 1) || 1)
  const count = r.COUNT ? +r.COUNT : Infinity
  const byday = r.BYDAY ? r.BYDAY.split(',').map((x) => x.trim().toUpperCase()) : []
  const bymonthday = r.BYMONTHDAY ? r.BYMONTHDAY.split(',').map(Number).filter((x) => x) : []
  const bymonth = r.BYMONTH ? r.BYMONTH.split(',').map(Number) : []
  const setpos = r.BYSETPOS ? r.BYSETPOS.split(',').map(Number) : []
  const wkst = Math.max(0, DAYS.indexOf(r.WKST ?? 'MO'))
  const out: Wall[] = []
  let produced = 0
  const time = { h: start.h, mi: start.mi, s: start.s }
  const startKey = wallMs(start)
  const push = (y: number, m: number, d: number): boolean => {
    const w = { y, m, d, ...time }
    const k = wallMs(w)
    if (k < startKey) return true
    if (untilCheck && !untilCheck(w)) return false
    produced++
    if (produced > count) return false
    if (k > to) return false
    if (k >= from) out.push(w)
    return out.length < maxOut
  }
  const SAFETY = 20000
  if (freq === 'DAILY') {
    for (let i = 0; i < SAFETY; i++) {
      const w = wallOf(startKey + i * interval * 86400000)
      if (bymonth.length && !bymonth.includes(w.m)) continue
      if (byday.length && !byday.some((b) => b.slice(-2) === DAYS[weekday(w.y, w.m, w.d)])) continue
      if (bymonthday.length && !monthDays(w.y, w.m, bymonthday).includes(w.d)) continue
      if (!push(w.y, w.m, w.d)) break
    }
  } else if (freq === 'WEEKLY') {
    const days = byday.length ? byday.map((b) => DAYS.indexOf(b.slice(-2))).filter((x) => x >= 0) : [weekday(start.y, start.m, start.d)]
    // First day of the week that holds the start, counting from WKST.
    const sd = weekday(start.y, start.m, start.d)
    const weekStart = Date.UTC(start.y, start.m - 1, start.d) - ((sd - wkst + 7) % 7) * 86400000
    let stop = false
    for (let i = 0; i < SAFETY && !stop; i++) {
      const base = weekStart + i * interval * 7 * 86400000
      const list = days.map((wd) => base + ((wd - wkst + 7) % 7) * 86400000).sort((a, b) => a - b).map(wallOf)
      for (const w of applySetPos(list, setpos)) {
        if (bymonth.length && !bymonth.includes(w.m)) continue
        if (!push(w.y, w.m, w.d)) {
          stop = true
          break
        }
      }
    }
  } else if (freq === 'MONTHLY') {
    let stop = false
    for (let i = 0; i < SAFETY && !stop; i++) {
      const mi = start.m - 1 + i * interval
      const y = start.y + Math.floor(mi / 12)
      const m = (mi % 12) + 1
      if (bymonth.length && !bymonth.includes(m)) continue
      let list: number[]
      if (byday.length && bymonthday.length) list = monthByDay(y, m, byday).filter((d) => monthDays(y, m, bymonthday).includes(d))
      else if (byday.length) list = monthByDay(y, m, byday)
      else if (bymonthday.length) list = monthDays(y, m, bymonthday).sort((a, b) => a - b)
      else list = start.d <= daysInMonth(y, m) ? [start.d] : [] // the 31st skips shorter months
      for (const d of applySetPos(list, setpos)) {
        if (!push(y, m, d)) {
          stop = true
          break
        }
      }
    }
  } else if (freq === 'YEARLY') {
    let stop = false
    for (let i = 0; i < SAFETY / 10 && !stop; i++) {
      const y = start.y + i * interval
      const months = bymonth.length ? bymonth : [start.m]
      const list: [number, number][] = []
      for (const m of months) {
        let days: number[]
        if (byday.length) days = monthByDay(y, m, byday)
        else if (bymonthday.length) days = monthDays(y, m, bymonthday)
        else days = start.d <= daysInMonth(y, m) ? [start.d] : []
        for (const d of days) list.push([m, d])
      }
      for (const [m, d] of applySetPos(list, setpos)) {
        if (!push(y, m, d)) {
          stop = true
          break
        }
      }
    }
  } else {
    push(start.y, start.m, start.d) // unknown rule: just the first one
  }
  return out
}

// ---------- The whole file ----------

function parseDuration(v: string): number {
  const m = v.match(/^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/)
  if (!m) return 0
  const ms = ((+(m[2] ?? 0) * 7 + +(m[3] ?? 0)) * 86400 + +(m[4] ?? 0) * 3600 + +(m[5] ?? 0) * 60 + +(m[6] ?? 0)) * 1000
  return m[1] === '-' ? -ms : ms
}

export function parseIcs(text: string): Calendar {
  const lines = unfold(text)
  const vtz = new Map<string, VTimezone>()
  const raw: { props: Prop[] }[] = []
  let calName = ''
  // First pass: collect time zones and raw events.
  const stack: string[] = []
  let cur: Prop[] | null = null
  let tz: VTimezone | null = null
  let obs: { kind: string; props: Prop[] } | null = null
  for (const line of lines) {
    if (!line.trim()) continue
    const p = parseLine(line)
    if (!p) continue
    if (p.name === 'BEGIN') {
      const what = p.value.trim().toUpperCase()
      stack.push(what)
      if (what === 'VEVENT') cur = []
      else if (what === 'VTIMEZONE') tz = { id: '', observances: [] }
      else if ((what === 'STANDARD' || what === 'DAYLIGHT') && tz) obs = { kind: what, props: [] }
      continue
    }
    if (p.name === 'END') {
      const what = p.value.trim().toUpperCase()
      stack.pop()
      if (what === 'VEVENT' && cur) {
        raw.push({ props: cur })
        cur = null
      } else if ((what === 'STANDARD' || what === 'DAYLIGHT') && tz && obs) {
        const get = (n: string) => obs!.props.find((x) => x.name === n)?.value ?? ''
        const off = (v: string) => {
          const m = v.trim().match(/^([+-])(\d{2})(\d{2})/)
          return m ? (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +m[3]) : 0
        }
        const st = parseWall(get('DTSTART'))
        if (st)
          tz.observances.push({
            start: st.wall,
            offsetFrom: off(get('TZOFFSETFROM')),
            offsetTo: off(get('TZOFFSETTO')),
            rrule: get('RRULE') || undefined,
            rdates: obs.props
              .filter((x) => x.name === 'RDATE')
              .flatMap((x) => x.value.split(','))
              .map((v) => parseWall(v)?.wall)
              .filter(Boolean) as Wall[]
          })
        obs = null
      } else if (what === 'VTIMEZONE' && tz) {
        if (tz.id) vtz.set(tz.id, tz)
        tz = null
      }
      continue
    }
    if (obs) obs.props.push(p)
    else if (tz && p.name === 'TZID') tz.id = p.value.trim()
    else if (cur && stack[stack.length - 1] === 'VEVENT') cur.push(p) // skip VALARM inside events
    else if (!cur && p.name === 'X-WR-CALNAME') calName = unescapeText(p.value)
  }

  const events: IcsEvent[] = []
  for (const { props } of raw) {
    const one = (n: string) => props.find((x) => x.name === n)
    const dt = one('DTSTART')
    if (!dt) continue
    const st = parseWall(dt.value)
    if (!st) continue
    const allDay = st.dateOnly || dt.params.VALUE === 'DATE'
    const zone: Zone = st.utc ? { kind: 'utc' } : resolveZone(dt.params.TZID, vtz)
    const start = toMs(st.wall, zone)
    let end = start
    const de = one('DTEND')
    const dur = one('DURATION')
    if (de) {
      const e = parseWall(de.value)
      if (e) end = toMs(e.wall, e.utc ? { kind: 'utc' } : de.params.TZID ? resolveZone(de.params.TZID, vtz) : zone)
    } else if (dur) end = start + parseDuration(dur.value.trim())
    else if (allDay) end = start + 86400000
    if (end < start) end = start
    const times = (name: string) =>
      props
        .filter((x) => x.name === name)
        .flatMap((x) =>
          x.value.split(',').map((v) => {
            const w = parseWall(v)
            if (!w) return NaN
            if (w.dateOnly) return toMs({ ...w.wall, h: st.wall.h, mi: st.wall.mi, s: st.wall.s }, zone)
            return toMs(w.wall, w.utc ? { kind: 'utc' } : x.params.TZID ? resolveZone(x.params.TZID, vtz) : zone)
          })
        )
        .filter((n) => !isNaN(n))
    const rid = one('RECURRENCE-ID')
    let recurrenceId: number | undefined
    if (rid) {
      const w = parseWall(rid.value)
      if (w) recurrenceId = w.dateOnly ? toMs({ ...w.wall, h: st.wall.h, mi: st.wall.mi, s: st.wall.s }, zone) : toMs(w.wall, w.utc ? { kind: 'utc' } : rid.params.TZID ? resolveZone(rid.params.TZID, vtz) : zone)
    }
    const attendees: Attendee[] = []
    for (const a of props.filter((x) => x.name === 'ATTENDEE' || x.name === 'ORGANIZER')) {
      if (/^(RESOURCE|ROOM)$/i.test(a.params.CUTYPE ?? '')) continue
      const email = a.value.replace(/^mailto:/i, '').trim().toLowerCase()
      const name = (a.params.CN ?? '').trim()
      const known = attendees.find((x) => x.email && x.email === email)
      if (known) {
        if (a.name === 'ORGANIZER') known.organizer = true
        continue
      }
      attendees.push({
        name: name && name.toLowerCase() !== email ? name : '',
        email: email.includes('@') ? email : '',
        organizer: a.name === 'ORGANIZER' || undefined,
        declined: /^DECLINED$/i.test(a.params.PARTSTAT ?? '') || undefined
      })
    }
    const txt = (n: string) => unescapeText(one(n)?.value ?? '')
    events.push({
      uid: txt('UID') || `${start}-${txt('SUMMARY')}`,
      title: txt('SUMMARY').trim() || '(No title)',
      description: txt('DESCRIPTION'),
      location: txt('LOCATION'),
      url: (one('URL')?.value ?? '').trim(),
      start,
      end,
      allDay,
      cancelled: /^CANCELLED$/i.test(one('STATUS')?.value?.trim() ?? ''),
      attendees,
      recurrenceId,
      rrule: one('RRULE')?.value,
      exdates: times('EXDATE'),
      rdates: times('RDATE'),
      extra: props
        .filter((x) => x.name.startsWith('X-') && /CONF|MEETING|TEAMS|SKYPE|ZOOM|URL/i.test(x.name))
        .map((x) => unescapeText(x.value))
        .join('\n'),
      wall: st.wall,
      zone
    })
  }
  const owner = /^[^\s@]+@[^\s@]+$/.test(calName.trim()) ? calName.trim().toLowerCase() : ''
  return { name: calName, owner, events }
}

// ---------- Join links ----------

const JOIN: { service: string; re: RegExp }[] = [
  { service: 'Zoom', re: /https:\/\/[\w.-]*zoom\.us\/(?:j|my|w|s)\/[^\s"'<>)\]]+/i },
  { service: 'Teams', re: /https:\/\/teams\.microsoft\.com\/l\/meetup-join\/[^\s"'<>)\]]+/i },
  { service: 'Teams', re: /https:\/\/teams\.(?:live|microsoft)\.com\/meet\/[^\s"'<>)\]]+/i },
  { service: 'Google Meet', re: /https:\/\/meet\.google\.com\/[a-z]{3,4}-[a-z]{4}-[a-z]{3,4}/i },
  { service: 'Webex', re: /https:\/\/[\w.-]+\.webex\.com\/[^\s"'<>)\]]+/i },
  { service: 'Whereby', re: /https:\/\/whereby\.com\/[^\s"'<>)\]]+/i },
  { service: 'Slack', re: /https:\/\/app\.slack\.com\/huddle\/[^\s"'<>)\]]+/i },
  { service: 'GoTo', re: /https:\/\/(?:meet\.goto\.com|global\.gotomeeting\.com\/join)\/[^\s"'<>)\]]+/i },
  { service: 'Chime', re: /https:\/\/chime\.aws\/\d+/i },
  { service: 'Jitsi', re: /https:\/\/meet\.jit\.si\/[^\s"'<>)\]]+/i }
]

export function findJoinLink(...texts: string[]): { url: string; service: string } | undefined {
  const hay = texts.filter(Boolean).join('\n').replace(/&amp;/g, '&')
  for (const j of JOIN) {
    const m = hay.match(j.re)
    if (m) return { url: m[0].replace(/[.,;]+$/, ''), service: j.service }
  }
  return undefined
}

/** Plain text from an invite description (Google sometimes sends HTML). */
export function plainDescription(d: string): string {
  return d
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/-::~:~::~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~:~::~:~::-[\s\S]*$/, '') // Google's dial-in block
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

// ---------- Occurrences in a window ----------

/** Every occurrence that overlaps [from, to], with moved/cancelled copies applied. Declined ones are left out when the owner is known. */
export function occurrences(cals: Calendar[], from: number, to: number): Occurrence[] {
  const out: Occurrence[] = []
  for (const cal of cals) {
    const overrides = new Map<string, IcsEvent>()
    for (const e of cal.events) if (e.recurrenceId !== undefined) overrides.set(`${e.uid}|${e.recurrenceId}`, e)
    const add = (e: IcsEvent, start: number, end: number) => {
      if (e.allDay || e.cancelled) return
      if (end <= from || start >= to) return
      if (cal.owner && e.attendees.some((a) => a.email === cal.owner && a.declined)) return
      out.push({
        key: `${e.uid}|${start}`,
        uid: e.uid,
        title: e.title,
        description: e.description,
        location: e.location,
        start,
        end,
        attendees: e.attendees.filter((a) => !cal.owner || a.email !== cal.owner),
        join: findJoinLink(e.location, e.url, e.extra, e.description)
      })
    }
    for (const e of cal.events) {
      if (e.recurrenceId !== undefined) {
        // A changed single occurrence. Shown on its own (its master skips the original slot).
        add(e, e.start, e.end)
        continue
      }
      const len = e.end - e.start
      if (!e.rrule && !e.rdates.length) {
        add(e, e.start, e.end)
        continue
      }
      const ex = new Set(e.exdates)
      const starts = new Set<number>()
      if (e.rrule) {
        const r = parseRule(e.rrule)
        let until = Infinity
        if (r.UNTIL) {
          const u = parseWall(r.UNTIL)
          if (u) until = u.dateOnly ? toMs({ ...u.wall, h: 23, mi: 59, s: 59 }, e.zone) : toMs(u.wall, u.utc ? { kind: 'utc' } : e.zone)
        }
        // Wall-clock bounds a day wider than the window, to be safe across zones.
        const walls = expandWalls(e.wall, e.rrule, from - len - 2 * 86400000, to + 2 * 86400000, 5000, (w) => toMs(w, e.zone) <= until)
        for (const w of walls) starts.add(toMs(w, e.zone))
      } else starts.add(e.start)
      for (const r of e.rdates) starts.add(r)
      for (const s of starts) {
        if (ex.has(s) || overrides.has(`${e.uid}|${s}`)) continue
        add(e, s, s + len)
      }
    }
  }
  return out.sort((a, b) => a.start - b.start || a.title.localeCompare(b.title))
}
