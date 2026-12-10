import { useEffect, useState } from 'react'
import type { CalendarLink } from './env'
import type { Settings } from './settings'

// One place for settings that aren't about a single script or recap.

interface Props {
  s: Settings
  update: (patch: Partial<Settings>) => void
  onClose: () => void
  focus?: string
}

export default function SettingsPanel({ s, update, onClose, focus }: Props) {
  useEffect(() => {
    if (focus) document.getElementById(`set-${focus}`)?.scrollIntoView({ block: 'start' })
  }, [focus])
  return (
    <div className="ai settings-panel">
      <div className="ai-head">
        <span className="brand">Settings</span>
        <div className="spacer" />
        <button className="icon" title="Close" onClick={onClose}>✕</button>
      </div>
      <div className="recap-scroll">
        <CalendarSettings />
        <CallSettings s={s} update={update} />
        <SpeakerSettings s={s} update={update} />
      </div>
    </div>
  )
}

function CalendarSettings() {
  const [links, setLinks] = useState<CalendarLink[]>([])
  const [url, setUrl] = useState('')
  const [label, setLabel] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({})
  const [help, setHelp] = useState(false)
  useEffect(() => {
    window.bar.calendar.links().then(setLinks).catch(() => {})
  }, [])

  const add = async () => {
    if (!url.trim()) return
    setBusy(true)
    setMsg({})
    const r = await window.bar.calendar.add(url, label)
    setBusy(false)
    if (r.error) return setMsg({ error: r.error })
    setLinks(r.ok ?? [])
    setUrl('')
    setLabel('')
    setMsg({ ok: `Calendar added (${r.events} event${r.events === 1 ? '' : 's'} read).` })
  }
  const refresh = async () => {
    setBusy(true)
    setLinks(await window.bar.calendar.refresh())
    setBusy(false)
    setMsg({ ok: 'Checked just now.' })
  }

  return (
    <section className="panel" id="set-calendar">
      <div className="section-title">Calendar <span className="hint">shows your next meeting and who's on it</span></div>
      {links.map((l) => (
        <div key={l.id} className="controls">
          <div className="grow">
            <div dir="auto">{l.label}</div>
            <div className={l.error ? 'error' : 'hint'}>
              {l.error ? l.error : l.fetchedAt ? `${l.host} · checked ${new Date(l.fetchedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : l.host}
            </div>
          </div>
          <button className="icon" title="Remove this calendar" onClick={() => window.bar.calendar.remove(l.id).then(setLinks)}>🗑</button>
        </div>
      ))}
      <div className="controls">
        <input className="field grow" type="password" placeholder="Paste your private calendar link (https://… or webcal://…)" value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
        <input className="field" style={{ width: 110 }} placeholder="Name (optional)" value={label} onChange={(e) => setLabel(e.target.value)} />
        <button className="ghost" disabled={busy || !url.trim()} onClick={add}>{busy ? 'Checking…' : 'Add'}</button>
        {links.length > 0 && <button className="icon" title="Check for changes now" disabled={busy} onClick={refresh}>↻</button>}
      </div>
      {msg.error && <div className="error">{msg.error}</div>}
      {msg.ok && <div className="ok">{msg.ok}</div>}
      <div className="hint">
        The link is kept encrypted on this computer. PrompterBar downloads your calendar from it every 15 minutes and keeps a copy for when you're offline. Nothing else is sent anywhere.{' '}
        <button className="link" onClick={() => setHelp((v) => !v)}>{help ? 'Hide' : 'Where do I find this link?'}</button>
      </div>
      {help && (
        <div className="hint help">
          <b>Google Calendar:</b> open calendar.google.com on a computer → ⚙ Settings → under "Settings for my calendars" click your calendar → scroll to "Integrate calendar" → copy <b>Secret address in iCal format</b>.
          <br />
          <b>Outlook / Microsoft 365:</b> outlook.office.com → ⚙ Settings → Calendar → Shared calendars → "Publish a calendar" → pick your calendar and "Can view all details" → Publish → copy the <b>ICS</b> link.
          <br />
          <b>Outlook.com:</b> outlook.live.com → ⚙ → Calendar → Shared calendars → Publish a calendar → copy the ICS link.
          <br />
          Treat this link like a password: anyone who has it can see your calendar. If it ever leaks, reset it in the same place and paste the new one here.
        </div>
      )}
    </section>
  )
}

function CallSettings({ s, update }: { s: Settings; update: Props['update'] }) {
  const platform = window.bar?.platform
  return (
    <section className="panel" id="set-calls">
      <div className="section-title">Call detection</div>
      {platform === 'win32' ? (
        <>
          <label className="check">
            <input type="checkbox" checked={s.callDetect} onChange={(e) => update({ callDetect: e.target.checked })} />
            Ask me to record when a call starts (Zoom, Teams, Webex, Slack, Discord, Meet in your browser…)
          </label>
          <div className="hint">PrompterBar checks every few seconds which apps are using your microphone, the same list Windows shows in its privacy settings. It only asks; it never records by itself.</div>
          {s.callMuted.length > 0 && (
            <div className="recap-people">
              <span className="hint">Not asking for:</span>
              {s.callMuted.map((id) => (
                <span key={id} className="chip">
                  <span>{id}</span>
                  <button className="chip-x" title={`Ask again for ${id}`} onClick={() => update({ callMuted: s.callMuted.filter((x) => x !== id) })}>✕</button>
                </span>
              ))}
            </div>
          )}
        </>
      ) : (
        <div className="hint">{platform === 'darwin' ? 'On Mac this is not available yet: macOS does not let apps see which other app is using the microphone without extra permissions. Press ● Record (Ctrl+Alt+C) when your call starts.' : 'Not available on this system.'}</div>
      )}
    </section>
  )
}

function SpeakerSettings({ s, update }: { s: Settings; update: Props['update'] }) {
  const [info, setInfo] = useState<{ ready: boolean; downloadMb: number; libvosk: boolean } | null>(null)
  useEffect(() => {
    window.bar.speakers?.info().then(setInfo).catch(() => {})
  }, [])
  return (
    <section className="panel" id="set-speakers">
      <div className="section-title">Speaker names</div>
      <label className="check">
        <input type="checkbox" checked={s.speakerNames} onChange={(e) => update({ speakerNames: e.target.checked })} />
        After transcribing, tell voices apart and put names on people I've named before
      </label>
      <div className="hint">
        Works on this computer, nothing is uploaded. Lines are grouped by voice into Speaker 1, 2… In a recap, pick who a speaker is under "Voices"; their voice fingerprint (a short list of numbers, not a recording) is saved on their People page so later calls name them by themselves. You can correct any name, and forget a voice on the person's page.
        {info && !info.ready ? ` The first time, press 🗣 Find speakers in a recap to download the voice model (${info.downloadMb} MB from alphacephei.com).` : ''}
        {info?.ready ? ' The voice model is on this computer.' : ''}
      </div>
    </section>
  )
}
