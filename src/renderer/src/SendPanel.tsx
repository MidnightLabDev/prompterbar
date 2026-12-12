import { t } from './i18n'
import { useEffect, useState } from 'react'
import type { IntegrationState, Recap } from './env'
import { toExport } from './recapFormat'

// "Send to Notion" / "Send to Linear" for one recap. Nothing is sent until you press a button here.

export default function SendPanel({ r, service, onClose, onOpenSettings }: { r: Recap; service: 'notion' | 'linear'; onClose: () => void; onOpenSettings: () => void }) {
  const [st, setSt] = useState<IntegrationState | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState<{ url: string; label: string }[]>([])
  // Notion destination search
  const [picking, setPicking] = useState(false)
  const [q, setQ] = useState('')
  const [targets, setTargets] = useState<{ id: string; type: 'database' | 'page'; title: string }[]>([])
  // Linear teams
  const [teams, setTeams] = useState<{ id: string; name: string; key: string }[]>([])

  useEffect(() => {
    window.bar.integrations.state().then(setSt)
  }, [])
  if (!st) return null
  const connected = service === 'notion' ? st.notion : st.linear
  const name = service === 'notion' ? 'Notion' : 'Linear'

  const save = async (patch: Parameters<typeof window.bar.integrations.save>[0]) => setSt(await window.bar.integrations.save(patch))
  const search = async () => {
    setBusy(true)
    setError('')
    const res = await window.bar.integrations.notionTargets(q)
    setBusy(false)
    if (res.error) return setError(res.error)
    setTargets(res.ok ?? [])
    if (!res.ok?.length) setError(t('Nothing found. In Notion, open the page or database → ••• → Connections → add your integration, then search again.'))
  }
  const loadTeams = async () => {
    setBusy(true)
    setError('')
    const res = await window.bar.integrations.linearTeams()
    setBusy(false)
    if (res.error) return setError(res.error)
    setTeams(res.ok ?? [])
  }
  const people = async () => (await window.bar.people.forRecap(r.id)).linked.map((p) => p.name)
  const send = async () => {
    setBusy(true)
    setError('')
    setDone([])
    const ex = toExport(r, await people())
    if (service === 'notion') {
      const res = await window.bar.integrations.sendNotion(ex, st.notionTranscript)
      if (res.error) setError(t(res.error))
      else setDone([{ url: res.ok!.url, label: t('Open the page in Notion') }])
    } else {
      const res = await window.bar.integrations.sendLinear(ex, st.linearMode)
      if (res.error) setError(t(res.error))
      else setDone(res.ok!.issues.map((i) => ({ url: i.url, label: `${i.id} ${i.title}` })))
    }
    setBusy(false)
  }
  const items = (r.summary ?? '').split('\n').filter((l) => /^\s*[-*•]\s+\[ \]\s+/.test(l)).length

  return (
    <div className="panel send-panel">
      <div className="controls">
        <b>{t('Send to {service}', { service: name })}</b>
        <div className="spacer" />
        <button className="icon" title={t("Close")} onClick={onClose}>✕</button>
      </div>
      {!connected ? (
        <div className="controls">
          <span className="hint grow">{service === 'notion' ? t('Add your Notion token first. It stays on this computer, encrypted.') : t('Add your Linear API key first. It stays on this computer, encrypted.')}</span>
          <button className="ghost" onClick={onOpenSettings}>{t("Open settings")}</button>
        </div>
      ) : service === 'notion' ? (
        <>
          <div className="controls">
            <span className="grow" dir="auto">
              {t('Into:')} {st.notionTarget ? <b>{st.notionTarget.title}</b> : <span className="hint">{t("not chosen yet")}</span>}
              {st.notionTarget && <span className="hint"> ({st.notionTarget.type === 'database' ? t('database: a new row') : t('page: a new sub-page')})</span>}
            </span>
            <button className="ghost" onClick={() => { setPicking((v) => !v); if (!picking && !targets.length) search() }}>{st.notionTarget ? t('Change…') : t('Choose…')}</button>
          </div>
          {picking && (
            <div className="picker-list">
              <div className="controls">
                <input className="field grow" placeholder={t("Search your Notion pages and databases")} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && search()} />
                <button className="ghost" disabled={busy} onClick={search}>{t("Search")}</button>
              </div>
              <div className="items short">
                {targets.map((x) => (
                  <div key={x.id} className="item" dir="auto" onClick={() => { save({ notionTarget: x }); setPicking(false) }}>
                    {x.type === 'database' ? '▦' : '📄'} {x.title}
                  </div>
                ))}
              </div>
            </div>
          )}
          <label className="check">
            <input type="checkbox" checked={st.notionTranscript} onChange={(e) => save({ notionTranscript: e.target.checked })} />
            {t("Include the transcript (folded away in a toggle)")}
          </label>
          <div className="hint">{t("Creates a page with the title, date, people, summary, decisions, action items as to-dos and your notes.")}</div>
        </>
      ) : (
        <>
          <div className="controls">
            <label className="grow">
              {t("Team")}
              <select className="grow" value={st.linearTeam?.id ?? ''} onFocus={() => !teams.length && loadTeams()} onChange={(e) => { const team = teams.find((x) => x.id === e.target.value); if (team) save({ linearTeam: team }) }}>
                {!st.linearTeam && <option value="">{t("Choose a team…")}</option>}
                {st.linearTeam && !teams.some((x) => x.id === st.linearTeam!.id) && <option value={st.linearTeam.id}>{st.linearTeam.name}</option>}
                {teams.map((x) => (
                  <option key={x.id} value={x.id}>{x.name} ({x.key})</option>
                ))}
              </select>
            </label>
            {!teams.length && <button className="ghost" disabled={busy} onClick={loadTeams}>{t("Load teams")}</button>}
          </div>
          <div className="controls">
            <label className="check"><input type="radio" checked={st.linearMode === 'each'} onChange={() => save({ linearMode: 'each' })} /> {t('One issue per action item ({n})', { n: items })}</label>
            <label className="check"><input type="radio" checked={st.linearMode === 'one'} onChange={() => save({ linearMode: 'one' })} /> {t("One issue with a checklist")}</label>
          </div>
          {!r.summary && <div className="hint warn">{t("Summarize the call first: the action items come from the summary.")}</div>}
        </>
      )}
      {connected && (
        <div className="controls">
          <button className="primary" disabled={busy || (service === 'notion' ? !st.notionTarget : !st.linearTeam)} onClick={send}>{busy ? t('Working…') : t('Send to {service}', { service: name })}</button>
          <span className="hint">{service === 'notion' ? t('Sends this recap to Notion now, using your own token.') : t('Sends this recap to Linear now, using your own key.')}</span>
        </div>
      )}
      {error && <div className="error" onClick={() => setError('')}>{error}</div>}
      {done.length > 0 && (
        <div className="sent">
          <div className="ok">{t("Sent ✓")}</div>
          {done.map((d) => (
            <button key={d.url} className="link" dir="auto" onClick={() => window.bar.openExternal(d.url)}>{d.label}</button>
          ))}
        </div>
      )}
    </div>
  )
}
