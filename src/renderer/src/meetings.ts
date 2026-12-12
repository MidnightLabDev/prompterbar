import { locale, t } from './i18n'
import { useEffect, useState } from 'react'
import type { Meeting } from './env'

// Meetings from your calendar links, kept fresh while the app is open.

export function useMeetings(): { meetings: Meeting[]; now: number; reload: () => void } {
  const [meetings, setMeetings] = useState<Meeting[]>([])
  const [now, setNow] = useState(Date.now())
  const reload = () => {
    window.bar?.calendar?.upcoming().then(setMeetings).catch(() => {})
  }
  useEffect(() => {
    reload()
    window.bar?.calendar?.onUpdated(reload)
    const t = window.setInterval(() => setNow(Date.now()), 30000)
    const r = window.setInterval(reload, 5 * 60000) // occurrences roll forward even without a new fetch
    return () => {
      clearInterval(t)
      clearInterval(r)
    }
  }, [])
  return { meetings: meetings.filter((m) => m.end > now), now, reload }
}

/** The meeting to show in the title bar: one running now, or the next one in the coming 12 hours. */
export function nextMeeting(list: Meeting[], now: number): Meeting | null {
  const running = list.find((m) => m.start <= now && m.end > now)
  const next = list.find((m) => m.start > now)
  // A meeting starting within 5 minutes beats one that is nearly over.
  if (running && next && next.start - now <= 5 * 60000 && running.end - now <= 10 * 60000) return next
  if (running) return running
  return next && next.start - now <= 12 * 3600000 ? next : null
}

export function untilText(m: Meeting, now: number): string {
  if (m.start <= now) {
    const left = Math.round((m.end - now) / 60000)
    return left <= 1 ? t('ending now') : t('now, {n} min left', { n: left })
  }
  const mins = Math.round((m.start - now) / 60000)
  if (mins < 1) return t('starting now')
  if (mins < 60) return t('in {n} min', { n: mins })
  const h = Math.floor(mins / 60)
  const rest = mins % 60
  if (h < 6) return rest ? t('in {h} h {n} min', { h, n: rest }) : t('in {h} h', { h })
  return t('at {time}', { time: timeOf(m.start) })
}

export const timeOf = (ms: number) => new Date(ms).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })

export function whenText(m: Meeting): string {
  const d = new Date(m.start)
  const today = new Date()
  const tomorrow = new Date(Date.now() + 86400000)
  const same = (a: Date, b: Date) => a.toDateString() === b.toDateString()
  const day = same(d, today) ? t('Today') : same(d, tomorrow) ? t('Tomorrow') : d.toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short' })
  return `${day}, ${timeOf(m.start)}–${timeOf(m.end)}`
}
