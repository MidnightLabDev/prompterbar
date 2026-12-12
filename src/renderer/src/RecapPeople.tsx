import { t } from './i18n'
import { useEffect, useState } from 'react'
import type { PersonSummary, RecapPeople as Linked } from './env'

// "People on this call": pick people, quick-add new ones, and confirm the ones PrompterBar spotted in the recap.
// Spotted names are only suggestions: nobody is linked until you click.

export default function RecapPeople({ recapId, version, onOpenPerson }: { recapId: string; version: string; onOpenPerson: (id: string) => void }) {
  const [state, setState] = useState<Linked>({ linked: [], suggestions: [] })
  const [all, setAll] = useState<PersonSummary[]>([])
  const [q, setQ] = useState('')
  const [open, setOpen] = useState(false)

  const load = () => {
    window.bar.people.forRecap(recapId).then(setState).catch(() => {})
    window.bar.people.list('').then(setAll).catch(() => {})
  }
  // Reload when the recap's text changes (new transcript or summary can mention new people).
  useEffect(load, [recapId, version])

  const ids = state.linked.map((p) => p.id)
  const setIds = async (next: string[]) => {
    await window.bar.people.setRecap(recapId, next)
    load()
  }
  const add = (id: string) => {
    setQ('')
    setOpen(false)
    if (!ids.includes(id)) setIds([...ids, id])
  }
  const quickAdd = async () => {
    const name = q.trim()
    if (!name) return
    const exact = all.find((p) => p.name.toLowerCase() === name.toLowerCase() || p.aliases.some((a) => a.toLowerCase() === name.toLowerCase()))
    if (exact) return add(exact.id)
    const res = await window.bar.people.save({ name })
    if (res.ok) add(res.ok.id)
  }
  const ql = q.trim().toLowerCase()
  const matches = all.filter((p) => !ids.includes(p.id) && (!ql || [p.name, ...p.aliases, p.company ?? ''].some((x) => x.toLowerCase().includes(ql)))).slice(0, 6)

  return (
    <div className="recap-people">
      <span className="hint">{t("People on this call:")}</span>
      {state.linked.map((p) => (
        <span key={p.id} className="chip">
          <button className="chip-name" dir="auto" title={t("Open {name}'s page", { name: p.name })} onClick={() => onOpenPerson(p.id)}>{p.name}</button>
          <button className="chip-x" title={t("Not on this call")} onClick={() => setIds(ids.filter((x) => x !== p.id))}>✕</button>
        </span>
      ))}
      <span className="picker">
        <input
          className="field"
          dir="auto"
          placeholder={t("＋ Add someone")}
          value={q}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onChange={(e) => {
            setQ(e.target.value)
            setOpen(true)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') matches.length && ql && matches[0].name.toLowerCase().startsWith(ql) ? add(matches[0].id) : quickAdd()
            if (e.key === 'Escape') setOpen(false)
          }}
        />
        {open && (matches.length > 0 || q.trim()) && (
          <div className="menu">
            {matches.map((p) => (
              <button key={p.id} dir="auto" onMouseDown={(e) => e.preventDefault()} onClick={() => add(p.id)}>
                {p.name}
                {p.company ? <span className="hint"> · {p.company}</span> : null}
              </button>
            ))}
            {q.trim() && !all.some((p) => p.name.toLowerCase() === ql) && (
              <button className="new" dir="auto" onMouseDown={(e) => e.preventDefault()} onClick={quickAdd}>
                {t('＋ New person “{name}”', { name: q.trim() })}
              </button>
            )}
          </div>
        )}
      </span>
      {state.suggestions.map((s) => (
        <span key={s.id} className="chip suggest" title={s.count >= 1000 ? t('On the calendar invite for this call. Click ✓ if they were on it.') : t('Mentioned {n}× as “{as}”. Click ✓ if they were on this call.', { n: s.count, as: s.as })}>
          <span dir="auto">{s.name}?</span>
          <button className="chip-ok" title={t("Yes, add to this call")} onClick={() => add(s.id)}>✓</button>
          <button className="chip-x" title={t("No, they weren't on this call")} onClick={() => window.bar.people.dismiss(recapId, s.id).then(load)}>✕</button>
        </span>
      ))}
    </div>
  )
}
