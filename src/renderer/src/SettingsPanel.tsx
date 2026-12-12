import { locale, resolveUiLang, t, tb, UI_LANGS } from './i18n'
import { useEffect, useState } from 'react'
import type { CalendarLink } from './env'
import type { Settings } from './settings'

// One place for settings that aren't about a single script or recap.
const CONTRIBUTING = 'https://github.com/MidnightLabDev/prompterbar/blob/main/CONTRIBUTING.md'

interface Props {
  s: Settings
  update: (patch: Partial<Settings>) => void
  onClose: () => void
  focus?: string
}

export default function SettingsPanel({ s, update, onClose, focus }: Props) {
  const [busyKeys, setBusyKeys] = useState<string[]>([])
  useEffect(() => {
    window.bar?.shortcutsBusy?.().then(setBusyKeys).catch(() => {})
  }, [])
  useEffect(() => {
    if (focus) document.getElementById(`set-${focus}`)?.scrollIntoView({ block: 'start' })
  }, [focus])
  return (
    <div className="ai settings-panel">
      <div className="ai-head">
        <span className="brand">{t("Settings")}</span>
        <div className="spacer" />
        <button className="icon" title={t("Close")} onClick={onClose}>✕</button>
      </div>
      <div className="recap-scroll">
        <section className="panel" id="set-prompter">
          <div className="section-title">{t("Prompter")}</div>
          <label>
            {t('App language')}
            <select value={s.uiLang} onChange={(e) => update({ uiLang: e.target.value as Settings['uiLang'] })}>
              <option value="auto">{t('Automatic (from your system)')}</option>
              {UI_LANGS.map((l) => (
                <option key={l.id} value={l.id}>{l.native}</option>
              ))}
            </select>
          </label>
          {resolveUiLang(s.uiLang) !== 'en' && (
            <div className="hint">
              {t('Translations are written by people who use PrompterBar.')}{' '}
              <button className="link" onClick={() => window.bar.openExternal(CONTRIBUTING)}>{t('Help improve this translation')}</button>
            </div>
          )}
          <label className="check">
            <input type="checkbox" checked={s.showReadingLine} onChange={(e) => update({ showReadingLine: e.target.checked })} />
            {t('Show reading line')} <span className="hint">{t('(the yellow line across the middle; Ctrl+Alt+L turns it on and off)')}</span>
          </label>
          {busyKeys.length > 0 && (
            <div className="hint">
              {t('These shortcuts are taken by another app or by your system, so they do nothing here: {keys}.', { keys: busyKeys.join(', ') })} {t('Use the buttons on the bar instead, or free the key in the other app and restart PrompterBar.')}
            </div>
          )}
        </section>
        <CalendarSettings />
        <CallSettings s={s} update={update} />
        <SpeakerSettings s={s} update={update} />
        <TokenSettings service="notion" />
        <TokenSettings service="linear" />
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
    setMsg({ ok: t('Calendar added. Events read: {n}.', { n: r.events ?? 0 }) })
  }
  const refresh = async () => {
    setBusy(true)
    setLinks(await window.bar.calendar.refresh())
    setBusy(false)
    setMsg({ ok: t('Checked just now.') })
  }

  return (
    <section className="panel" id="set-calendar">
      <div className="section-title">{t("Calendar")} <span className="hint">{t("shows your next meeting and who's on it")}</span></div>
      {links.map((l) => (
        <div key={l.id} className="controls">
          <div className="grow">
            <div dir="auto">{l.label}</div>
            <div className={l.error ? 'error' : 'hint'}>
              {l.error ? l.error : l.fetchedAt ? `${l.host} · ${t('checked {time}', { time: new Date(l.fetchedAt).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) })}` : l.host}
            </div>
          </div>
          <button className="icon" title={t("Remove this calendar")} onClick={() => window.bar.calendar.remove(l.id).then(setLinks)}>🗑</button>
        </div>
      ))}
      <div className="controls">
        <input className="field grow" type="password" placeholder={t("Paste your private calendar link (https://… or webcal://…)")} value={url} onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
        <input className="field" style={{ width: 110 }} placeholder={t("Name (optional)")} value={label} onChange={(e) => setLabel(e.target.value)} />
        <button className="ghost" disabled={busy || !url.trim()} onClick={add}>{busy ? t('Checking…') : t('Add')}</button>
        {links.length > 0 && <button className="icon" title={t("Check for changes now")} disabled={busy} onClick={refresh}>↻</button>}
      </div>
      {msg.error && <div className="error">{msg.error}</div>}
      {msg.ok && <div className="ok">{msg.ok}</div>}
      <div className="hint">
        {t("The link is kept encrypted on this computer. PrompterBar downloads your calendar from it every 15 minutes and keeps a copy for when you're offline. Nothing else is sent anywhere.")}{' '}
        <button className="link" onClick={() => setHelp((v) => !v)}>{help ? t('Hide') : t('Where do I find this link?')}</button>
      </div>
      {help && (
        <div className="hint help">
          {tb('<b>Google Calendar:</b> open calendar.google.com on a computer → ⚙ Settings → under "Settings for my calendars" click your calendar → scroll to "Integrate calendar" → copy <b>Secret address in iCal format</b>.')}
          <br />
          {tb('<b>Outlook / Microsoft 365:</b> outlook.office.com → ⚙ Settings → Calendar → Shared calendars → "Publish a calendar" → pick your calendar and "Can view all details" → Publish → copy the <b>ICS</b> link.')}
          <br />
          {tb('<b>Outlook.com:</b> outlook.live.com → ⚙ → Calendar → Shared calendars → Publish a calendar → copy the ICS link.')}
          <br />
          {t("Treat this link like a password: anyone who has it can see your calendar. If it ever leaks, reset it in the same place and paste the new one here.")}
        </div>
      )}
    </section>
  )
}

function CallSettings({ s, update }: { s: Settings; update: Props['update'] }) {
  const platform = window.bar?.platform
  return (
    <section className="panel" id="set-calls">
      <div className="section-title">{t("Call detection")}</div>
      {platform === 'win32' ? (
        <>
          <label className="check">
            <input type="checkbox" checked={s.callDetect} onChange={(e) => update({ callDetect: e.target.checked })} />
            {t("Ask me to record when a call starts (Zoom, Teams, Webex, Slack, Discord, Meet in your browser…)")}
          </label>
          <div className="hint">{t('PrompterBar checks every few seconds which apps are using your microphone, the same list Windows shows in its privacy settings. It only asks; it never records by itself.')}</div>
          {s.callMuted.length > 0 && (
            <div className="recap-people">
              <span className="hint">{t("Not asking for:")}</span>
              {s.callMuted.map((id) => (
                <span key={id} className="chip">
                  <span>{id}</span>
                  <button className="chip-x" title={t('Ask again for {app}', { app: id })} onClick={() => update({ callMuted: s.callMuted.filter((x) => x !== id) })}>✕</button>
                </span>
              ))}
            </div>
          )}
        </>
      ) : (
        <div className="hint">{platform === 'darwin' ? t('On Mac this is not available yet: macOS does not let apps see which other app is using the microphone without extra permissions. Press ● Record (Ctrl+Alt+C) when your call starts.') : t('Not available on Linux yet. Press ● Record (Ctrl+Alt+C) when your call starts.')}</div>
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
      <div className="section-title">{t("Speaker names")}</div>
      <label className="check">
        <input type="checkbox" checked={s.speakerNames} onChange={(e) => update({ speakerNames: e.target.checked })} />
        {t("After transcribing, tell voices apart and put names on people I've named before")}
      </label>
      <div className="hint">
        {t('Works on this computer, nothing is uploaded. Lines are grouped by voice into Speaker 1, 2… In a recap, pick who a speaker is under "Voices"; their voice fingerprint (a short list of numbers, not a recording) is saved on their People page so later calls name them by themselves. You can correct any name, and forget a voice on the person\'s page.')}
        {info && !info.ready ? ' ' + t('The first time, press 🗣 Find speakers in a recap to download the voice model ({mb} MB from alphacephei.com).', { mb: info.downloadMb }) : ''}
        {info?.ready ? ' ' + t('The voice model is on this computer.') : ''}
      </div>
    </section>
  )
}

// A function, so the text is translated when it is shown (not when the app starts).
const tokenHelp = (service: 'notion' | 'linear') =>
  service === 'notion' ? (
    <>
      {tb('1. Go to <b>notion.so/profile/integrations</b> (Settings → Connections → Develop or manage integrations) and press <b>New integration</b>. Give it a name like "PrompterBar", pick your workspace, type "Internal", and save.')}
      <br />
      {tb('2. Copy the <b>Internal Integration Secret</b> (it starts with ntn_ or secret_) and paste it here.')}
      <br />
      {tb('3. In Notion, open the page or database where recaps should go → <b>•••</b> (top right) → <b>Connections</b> → add your integration. PrompterBar can only see pages you share with it this way.')}
    </>
  ) : (
    <>
      {tb('1. In Linear, open <b>Settings → Account → Security & access</b> (linear.app/settings/account/security).')}
      <br />
      {tb('2. Under <b>Personal API keys</b>, press <b>New API key</b>, name it "PrompterBar" and copy the key (it starts with lin_api_).')}
      <br />
      {t('3. Paste it here. Issues you send are created as you.')}
    </>
  )

function TokenSettings({ service }: { service: 'notion' | 'linear' }) {
  const [has, setHas] = useState(false)
  const [token, setToken] = useState('')
  const [msg, setMsg] = useState<{ ok?: string; error?: string }>({})
  const [busy, setBusy] = useState(false)
  const [help, setHelp] = useState(false)
  const name = service === 'notion' ? 'Notion' : 'Linear'
  useEffect(() => {
    window.bar.integrations.state().then((st) => setHas(st[service]))
  }, [])
  const test = async () => {
    setMsg({})
    setBusy(true)
    const r = await window.bar.integrations.test(service)
    setBusy(false)
    setMsg(r.error ? { error: r.error } : { ok: r.ok })
  }
  const saveToken = async () => {
    if (!token.trim()) return
    const st = await window.bar.integrations.save(service === 'notion' ? { notionToken: token } : { linearToken: token })
    setHas(st[service])
    setToken('')
    await test()
  }
  const remove = async () => {
    if (!confirm(service === 'notion' ? t('Remove your Notion token from this computer?') : t('Remove your Linear key from this computer?'))) return
    const st = await window.bar.integrations.save(service === 'notion' ? { notionToken: '' } : { linearToken: '' })
    setHas(st[service])
    setMsg({ ok: t('Removed.') })
  }
  return (
    <section className="panel" id={`set-${service}`}>
      <div className="section-title">{name} <span className="hint">{service === 'notion' ? t('send recaps as pages') : t('send recaps as issues')}</span></div>
      {has ? (
        <div className="controls">
          <span className="grow">✓ {service === 'notion' ? t('Token saved (encrypted)') : t('API key saved (encrypted)')}</span>
          <button className="ghost" disabled={busy} onClick={test}>{busy ? t('Testing…') : t('Test')}</button>
          <button className="ghost" onClick={remove}>{t("Remove")}</button>
        </div>
      ) : (
        <div className="controls">
          <input className="field grow" type="password" placeholder={service === 'notion' ? t('Paste your Notion integration secret') : t('Paste your Linear personal API key')} value={token} onChange={(e) => setToken(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && saveToken()} />
          <button className="ghost" disabled={!token.trim() || busy} onClick={saveToken}>{t('Save & test')}</button>
        </div>
      )}
      {msg.error && <div className="error">{msg.error}</div>}
      {msg.ok && <div className="ok">{msg.ok}</div>}
      <div className="hint">
        {t('Only used when you press Send to {service} on a recap (or Test here).', { service: name })}{' '}
        <button className="link" onClick={() => setHelp((v) => !v)}>{help ? t('Hide') : service === 'notion' ? t('Where do I get a token?') : t('Where do I get a key?')}</button>
      </div>
      {help && <div className="hint help">{tokenHelp(service)}</div>}
    </section>
  )
}
