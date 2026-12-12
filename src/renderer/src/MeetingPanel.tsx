import { t } from './i18n'
import { useEffect, useRef, useState } from 'react'
import type { Meeting } from './env'
import { mdToHtml } from './recapFormat'
import { untilText, whenText } from './meetings'
import { summaryLang } from './settings'

// A meeting from your calendar: when, the join link, who is on it (matched to People) and talking points.

interface Props {
  meetings: Meeting[]
  now: number
  selected: string | null
  onSelect: (key: string | null) => void
  onClose: () => void
  onOpenPerson: (id: string) => void
  onChanged: () => void
  onOpenSettings: () => void
}

export default function MeetingPanel(p: Props) {
  const m = p.meetings.find((x) => x.key === p.selected) ?? null
  return (
    <div className="ai meeting-panel">
      <div className="ai-head">
        <span className="brand">{m ? t('Meeting') : t('Coming up')}</span>
        {m && <button className="ghost" onClick={() => p.onSelect(null)}>{t("All meetings")}</button>}
        <div className="spacer" />
        <button className="icon" title={t("Calendar settings")} onClick={p.onOpenSettings}>⚙</button>
        <button className="icon" title={t("Close")} onClick={p.onClose}>✕</button>
      </div>
      {m ? (
        <MeetingCard key={m.key} m={m} now={p.now} onOpenPerson={p.onOpenPerson} onChanged={p.onChanged} />
      ) : (
        <div className="items">
          {!p.meetings.length && <div className="empty hint">{t("No meetings in the next week. Add a calendar link in ⚙ Settings if you haven't yet.")}</div>}
          {p.meetings.map((x) => (
            <div key={x.key} className="item" onClick={() => p.onSelect(x.key)}>
              <div className="grow">
                <div className="item-title" dir="auto">{x.title}</div>
                <div className="hint">
                  {whenText(x)} · {untilText(x, p.now)}
                  {x.attendees.length ? ' · ' + t('People: {n}', { n: x.attendees.length }) : ''}
                  {x.join ? ` · ${x.join.service}` : ''}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

function MeetingCard({ m, now, onOpenPerson, onChanged }: { m: Meeting; now: number; onOpenPerson: (id: string) => void; onChanged: () => void }) {
  const [points, setPoints] = useState('')
  const pointsRef = useRef('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const [adding, setAdding] = useState<string | null>(null)
  const job = useRef<number | null>(null)
  useEffect(() => () => {
    if (job.current) window.bar.ai.cancel(job.current)
  }, [])

  const talkingPoints = async () => {
    setNote('')
    const inp = await window.bar.calendar.talkingInput(m.key)
    if (!inp) return setNote(t('This meeting is no longer on your calendar.'))
    const cfg = await window.bar.ai.config()
    if (!cfg.hasKey) {
      setPoints(inp.plain)
      setNote(t('Without AI: open items and your last calls. Set up AI (✨ AI in the Script tab, or Ollama for free and offline) for written talking points.'))
      return
    }
    pointsRef.current = ''
    setPoints('')
    setBusy(true)
    window.bar.ai.onChunk((x) => {
      if (x.id !== job.current) return
      pointsRef.current += x.text
      setPoints(pointsRef.current)
    })
    window.bar.ai.onDone((x) => {
      if (x.id !== job.current) return
      job.current = null
      setBusy(false)
      if (x.error) {
        setPoints(inp.plain)
        setNote(t('AI: {error} Showing the list without AI instead.', { error: t(x.error) }))
      }
    })
    job.current = await window.bar.ai.run({ task: 'talking', input: inp.input, language: summaryLang() || inp.language })
  }
  const stop = () => {
    if (job.current) window.bar.ai.cancel(job.current)
    job.current = null
    setBusy(false)
  }
  const addPerson = async (name: string, email: string) => {
    setAdding(email || name)
    const r = await window.bar.calendar.addPerson(name, email)
    setAdding(null)
    if (r.error) setNote(r.error)
    else onChanged()
  }

  return (
    <div className="recap-scroll">
      <div>
        <div className="item-title meeting-title" dir="auto">{m.title}</div>
        <div className="hint">{whenText(m)} · {untilText(m, now)}{m.calendar ? ` · ${m.calendar}` : ''}</div>
      </div>
      <div className="controls">
        {m.join ? (
          <button className="primary" onClick={() => window.bar.openExternal(m.join!.url)} title={m.join.url}>{t('Join {service}', { service: m.join.service })}</button>
        ) : (
          <span className="hint">{t("No join link in the invite")}{m.location ? `: ${m.location}` : ''}</span>
        )}
        {busy ? (
          <button className="ghost" onClick={stop}>{t("Stop")}</button>
        ) : (
          <button className="ghost ai-btn" onClick={talkingPoints} title={t("From the invite, open items with these people and your last calls. Uses your AI only when you press it; works without AI too.")}>{t("✨ Talking points")}</button>
        )}
      </div>
      {points && <div className="summary" dir="auto" dangerouslySetInnerHTML={{ __html: mdToHtml(points) }} />}
      {note && <div className="hint">{note}</div>}
      {m.attendees.length > 0 && (
        <>
          <div className="section-title">{t("People")}</div>
          <div className="recap-people">
            {m.attendees.map((a) =>
              a.personId ? (
                <span key={a.email || a.name} className="chip">
                  <button className="chip-name" dir="auto" title={t("Open {name}'s page", { name: a.personName ?? '' })} onClick={() => onOpenPerson(a.personId!)}>{a.personName}</button>
                  {a.organizer && <span className="hint">{t("organiser")}</span>}
                </span>
              ) : (
                <span key={a.email || a.name} className="chip suggest" title={a.email}>
                  <span dir="auto">{a.name}</span>
                  <button className="chip-ok" disabled={adding !== null} title={t('Add {name} to People', { name: a.name })} onClick={() => addPerson(a.name, a.email)}>＋</button>
                </span>
              )
            )}
          </div>
        </>
      )}
      {m.description && (
        <>
          <div className="section-title">{t("Invite")}</div>
          <div className="invite-text hint" dir="auto">{m.description}</div>
        </>
      )}
    </div>
  )
}
