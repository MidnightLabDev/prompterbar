import { t } from './i18n'
import { useEffect, useRef, useState } from 'react'
import type { ActionItem, PersonPage, PersonSummary } from './env'
import { clock } from './recorder'
import { isArabic, mdToHtml } from './recapFormat'
import { summaryLang } from './settings'
import { CADENCES, cadenceLabel, catchUpLine, dueLabel, isOverdue, lastTalked, personToMarkdown, plainBrief, shortDate } from './peopleFormat'

interface Props {
  openId: string | null
  setOpenId: (id: string | null) => void
  onOpenRecap: (id: string) => void
  pinned: string
  setPinned: (id: string) => void
}

export default function PeopleView(p: Props) {
  return (
    <div className="recaps people">
      {p.openId ? (
        <PersonView key={p.openId} id={p.openId} onBack={() => p.setOpenId(null)} onOpenRecap={p.onOpenRecap} pinned={p.pinned === p.openId} setPinned={(on) => p.setPinned(on ? p.openId! : '')} />
      ) : (
        <PeopleList onOpen={p.setOpenId} />
      )}
    </div>
  )
}

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase()

function PeopleList({ onOpen }: { onOpen: (id: string) => void }) {
  const [q, setQ] = useState('')
  const [items, setItems] = useState<PersonSummary[]>([])
  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const load = () => window.bar.people.list(q).then(setItems).catch(() => setItems([]))
  useEffect(() => {
    const timer = setTimeout(load, 150)
    return () => clearTimeout(timer)
  }, [q])

  const add = async () => {
    if (!name.trim()) return
    const res = await window.bar.people.save({ name })
    if (res.error) return setError(res.error)
    setName('')
    setAdding(false)
    onOpen(res.ok!.id)
  }
  const due = items.filter((x) => x.overdue).length

  return (
    <div className="library-list">
      <div className="controls">
        <input className="field grow" placeholder={t("Search people, companies, notes and to-dos")} value={q} onChange={(e) => setQ(e.target.value)} />
        <button className="ghost" onClick={() => setAdding((v) => !v)}>{t("＋ Add person")}</button>
      </div>
      {adding && (
        <div className="controls">
          <input className="field grow" dir="auto" autoFocus placeholder={t("Name, for example Sam Rivera")} value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
          <button className="primary" disabled={!name.trim()} onClick={add}>{t("Add")}</button>
        </div>
      )}
      {error && <div className="error" onClick={() => setError('')}>{error}</div>}
      {due > 0 && !q && <div className="hint warn">{t('Due a catch-up: {n}', { n: due })}</div>}
      <div className="items">
        {!items.length && <div className="empty hint">{q ? t('Nobody found.') : t('No people yet. Add someone, or open a recap and add the people on that call.')}</div>}
        {items.map((x) => (
          <div key={x.id} className={`item person-row${x.overdue ? ' catchup-due' : ''}`} onClick={() => onOpen(x.id)}>
            <div className="avatar">{initials(x.name)}</div>
            <div className="grow">
              <div className="item-title" dir="auto">{x.name}{x.company || x.role ? <span className="sub"> · {[x.role, x.company].filter(Boolean).join(', ')}</span> : null}</div>
              <div className="hint">
                {lastTalked(x)}
                {x.calls ? ' · ' + t('Calls: {n}', { n: x.calls }) : ''}
                {x.cadence ? <span className={x.overdue ? 'badge due' : ''}> · {catchUpLine(x)}</span> : null}
              </div>
            </div>
            <div className="counts">
              {x.openMe > 0 && <span className="badge" title={t("Things you owe them")}>{t('You owe {n}', { n: x.openMe })}</span>}
              {x.openThem > 0 && <span className="badge them" title={t("Things they owe you")}>{t('They owe {n}', { n: x.openThem })}</span>}
              {x.overdueItems > 0 && <span className="badge late" title={t("Past their due date")}>{t('{n} overdue', { n: x.overdueItems })}</span>}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

function PersonView({ id, onBack, onOpenRecap, pinned, setPinned }: { id: string; onBack: () => void; onOpenRecap: (id: string) => void; pinned: boolean; setPinned: (on: boolean) => void }) {
  const [g, setG] = useState<PersonPage | null>(null)
  const [missing, setMissing] = useState(false)
  const [name, setName] = useState('')
  const [notes, setNotes] = useState('')
  const [details, setDetails] = useState(false)
  const [flash, setFlash] = useState('')
  const [error, setError] = useState('')
  const [others, setOthers] = useState<PersonSummary[]>([])
  const [brief, setBrief] = useState('')
  const briefRef = useRef('')
  const [briefBusy, setBriefBusy] = useState(false)
  const [briefNote, setBriefNote] = useState('')
  const aiJob = useRef<number | null>(null)

  const reload = () =>
    window.bar.people.get(id).then((x) => {
      if (!x) return setMissing(true)
      setG(x)
      setName(x.person.name)
      setNotes(x.person.notes ?? '')
    })
  useEffect(() => {
    reload()
    return () => {
      if (aiJob.current) window.bar.ai.cancel(aiJob.current)
    }
  }, [id])

  if (missing) return <div className="hint">{t("This person was deleted.")} <button className="ghost" onClick={onBack}>{t("Back")}</button></div>
  if (!g) return <div className="hint">{t("Loading…")}</div>
  const p = g.person

  const save = async (patch: Partial<PersonSummary>) => {
    const res = await window.bar.people.save({ id, ...patch })
    if (res.error) setError(res.error)
    reload()
  }
  const note = (msg: string) => {
    setFlash(msg)
    setTimeout(() => setFlash(''), 2500)
  }
  const remove = async () => {
    if (!confirm(t('Delete {name}? Their page and to-dos are deleted; your recaps stay.', { name: p.name }))) return
    await window.bar.people.remove(id)
    if (pinned) setPinned(false)
    onBack()
  }
  const mergeWith = async (otherId: string) => {
    const o = others.find((x) => x.id === otherId)
    if (!o || !confirm(t("Merge {other} into {name}? {other}'s calls, to-dos and names move to this page, and {other}'s page is removed.", { other: o.name, name: p.name }))) return
    await window.bar.people.merge(id, otherId)
    note(t('Merged {name}', { name: o.name }))
    reload()
  }

  const runBrief = async () => {
    setBriefNote('')
    const cfg = await window.bar.ai.config()
    if (!cfg.hasKey) {
      setBrief(plainBrief(g))
      setBriefNote(t('Quick brief without AI. Set up AI (✨ AI in the Script tab, or Ollama for free and offline) for a written one.'))
      return
    }
    const inp = await window.bar.people.briefInput(id)
    if (!inp) return
    briefRef.current = ''
    setBrief('')
    setBriefBusy(true)
    window.bar.ai.onChunk((m) => {
      if (m.id !== aiJob.current) return
      briefRef.current += m.text
      setBrief(briefRef.current)
    })
    window.bar.ai.onDone((m) => {
      if (m.id !== aiJob.current) return
      aiJob.current = null
      setBriefBusy(false)
      if (m.error) {
        setBrief(plainBrief(g))
        setBriefNote(t('AI: {error} Showing the quick brief instead.', { error: t(m.error) }))
      }
    })
    // A language picked under Recaps → ⚙ "Summaries in" wins over the language of the last call.
    const pick = summaryLang()
    aiJob.current = await window.bar.ai.run({ task: 'brief', input: inp.input, language: pick || inp.language, tone: inp.mixed && !pick ? 'mixed' : undefined })
  }
  const stopBrief = () => {
    if (aiJob.current) window.bar.ai.cancel(aiJob.current)
    aiJob.current = null
    setBriefBusy(false)
  }

  const md = () => personToMarkdown(g) + (brief.trim() ? `\n${brief.trim()}\n` : '')

  return (
    <div className="recap person">
      <div className="controls">
        <button className="icon" onClick={onBack} title={t("All people")}>←</button>
        <div className="avatar big">{initials(p.name)}</div>
        <input className="field grow title-field" dir="auto" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== p.name && save({ name: name.trim() })} />
        <button className={pinned ? 'icon on' : 'icon'} title={pinned ? t('Unpin from the prompter') : t('Pin their open items to the prompter, so you see them during the call')} onClick={() => setPinned(!pinned)}>📌</button>
        <button className="icon" title={t("Copy this page as Markdown")} onClick={() => navigator.clipboard.writeText(md()).then(() => note(t('Copied as Markdown')))}>{t("⧉ MD")}</button>
        <button className="icon" title={t("Save as .md")} onClick={() => window.bar.people.saveFile(p.name, md()).then((f) => f && note(t('Saved')))}>.md</button>
        <button className={details ? 'icon on' : 'icon'} title={t("Details, other names and catch-up")} onClick={() => { setDetails((v) => !v); window.bar.people.list('').then((l) => setOthers(l.filter((x) => x.id !== id))) }}>⚙</button>
        <button className="icon" title={t("Delete this person")} onClick={remove}>🗑</button>
      </div>
      <div className="hint">
        {[p.role, p.company].filter(Boolean).join(', ')}
        {p.role || p.company ? ' · ' : ''}
        {lastTalked(p)}
        {' · ' + t('Calls: {n}', { n: p.calls })}
        {p.cadence ? <span className={p.overdue ? 'badge due' : ''}> · {catchUpLine(p)}</span> : null}
        {p.email ? <span className="copyable" title={t("Click to copy")} onClick={() => navigator.clipboard.writeText(p.email!).then(() => note(t('Email copied')))}> · {p.email}</span> : null}
      </div>
      {flash && <div className="ok">{flash}</div>}
      {error && <div className="error" onClick={() => setError('')}>{error}</div>}

      {details && <Details p={p} others={others} save={save} onMerge={mergeWith} />}

      <div className="recap-scroll">
        <div className="controls">
          {briefBusy ? (
            <button className="ghost" onClick={stopBrief}>{t("Stop")}</button>
          ) : (
            <button className="ghost ai-btn" onClick={runBrief} title={t("A short brief from your last few calls and open items. Uses your AI only when you press it.")}>{t("✨ Where we left off")}</button>
          )}
          {brief && !briefBusy && <button className="icon" title={t("Hide the brief")} onClick={() => { setBrief(''); setBriefNote('') }}>✕</button>}
          <div className="spacer" />
          {!p.cadence || p.overdue ? (
            <button className="ghost" title={t("Count today as a catch-up, for a talk you didn't record")} onClick={() => save({ lastManual: Date.now() })}>{t("✓ Talked today")}</button>
          ) : null}
        </div>
        {brief && <div className="summary" dir="auto" dangerouslySetInnerHTML={{ __html: mdToHtml(brief) }} />}
        {briefNote && <div className="hint">{briefNote}</div>}

        <div className="owes">
          <ItemColumn title={t("You owe them")} owes="me" personId={id} items={g.items.filter((x) => x.owes === 'me')} onChange={reload} onOpenRecap={onOpenRecap} />
          <ItemColumn title={t("They owe you")} owes="them" personId={id} items={g.items.filter((x) => x.owes === 'them')} onChange={reload} onOpenRecap={onOpenRecap} />
        </div>

        <textarea className="editor notes" dir="auto" placeholder={t('Notes about {name}: family, preferences, what matters to them…', { name: p.name })} value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== (p.notes ?? '') && save({ notes })} />

        <div className="section-title">{t("Calls")}</div>
        {!g.calls.length && <div className="hint">{t('No calls yet. Open a recap and add {name} under "People on this call".', { name: p.name })}</div>}
        <div className="timeline">
          {g.calls.map((c) => (
            <div key={c.id} className="item" onClick={() => onOpenRecap(c.id)}>
              <div className="when mono">{shortDate(c.created)}</div>
              <div className="grow">
                <div className="item-title" dir="auto">{c.title}</div>
                <div className="hint">
                  {clock(c.duration)}
                  {c.others.length ? ' · ' + t('with {names}', { names: c.others.join(', ') }) : ''}
                  {c.summary ? ' · ' + t('summarised') : ''}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function Details({ p, others, save, onMerge }: { p: PersonSummary; others: PersonSummary[]; save: (patch: Partial<PersonSummary>) => void; onMerge: (id: string) => void }) {
  const [f, setF] = useState({ company: p.company ?? '', role: p.role ?? '', email: p.email ?? '', aliases: p.aliases.join(', ') })
  const blur = (k: keyof typeof f) => () => {
    if (k === 'aliases') {
      const list = f.aliases.split(/[,،\n]/).map((x) => x.trim()).filter(Boolean)
      if (list.join('|') !== p.aliases.join('|')) save({ aliases: list })
    } else if (f[k] !== (p[k] ?? '')) save({ [k]: f[k] })
  }
  const field = (k: keyof typeof f, label: string, ph: string) => (
    <label className="grow">
      {label}
      <input className="field grow" dir="auto" placeholder={ph} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} onBlur={blur(k)} />
    </label>
  )
  return (
    <div className="panel">
      <div className="controls">
        {field('role', t('Role'), t('optional'))}
        {field('company', t('Company'), t('optional'))}
        {field('email', t('Email'), t('optional'))}
      </div>
      <div className="controls">
        {field('aliases', t('Also called'), t('e.g. Kim, Kimberly'))}
      </div>
      <div className="controls hint">
        {p.voices ? (
          <>
            {t('🗣 Voice known from calls: {n}. Later recaps name {name} by voice.', { n: p.voices, name: p.name })}{' '}
            <button className="link" onClick={() => confirm(t("Forget {name}'s voice? Recaps keep the names already given.", { name: p.name })) && window.bar.people.forgetVoice(p.id).then(() => save({}))}>{t("Forget voice")}</button>
          </>
        ) : (
          <>{t('🗣 Voice not known yet. In a recap, pick {name} for their speaker under "Voices" and later calls will name them by voice.', { name: p.name })}</>
        )}
      </div>
      <div className="controls">
        <label>
          {t("Catch up")}
          <select value={p.cadence} onChange={(e) => save({ cadence: +e.target.value })}>
            {CADENCES.map((c) => (
              <option key={c.days} value={c.days}>{cadenceLabel(c.days)}</option>
            ))}
            {!CADENCES.some((c) => c.days === p.cadence) && <option value={p.cadence}>{cadenceLabel(p.cadence)}</option>}
          </select>
        </label>
        <div className="spacer" />
        {others.length > 0 && (
          <label title={t("Same person saved twice? Merge them into this page.")}>
            {t("Merge with")}
            <select value="" onChange={(e) => e.target.value && onMerge(e.target.value)}>
              <option value="">{t("Pick someone…")}</option>
              {others.map((o) => (
                <option key={o.id} value={o.id}>{o.name}</option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="hint">{t("Other names help PrompterBar spot this person in your recaps (for example a nickname or their name in Arabic). Separate them with commas.")}</div>
    </div>
  )
}

function ItemColumn({ title, owes, personId, items, onChange, onOpenRecap }: { title: string; owes: 'me' | 'them'; personId: string; items: ActionItem[]; onChange: () => void; onOpenRecap: (id: string) => void }) {
  const [text, setText] = useState('')
  const [due, setDue] = useState('')
  const [showDone, setShowDone] = useState(false)
  const open = items.filter((x) => !x.done)
  const done = items.filter((x) => x.done)
  const add = async () => {
    if (!text.trim()) return
    await window.bar.people.saveItem({ personId, owes, text, due: due || undefined })
    setText('')
    setDue('')
    onChange()
  }
  return (
    <div className="owe-col">
      <div className="section-title">
        {title} <span className="hint">{open.length ? t('{n} open', { n: open.length }) : t('nothing open')}</span>
      </div>
      {open.map((it) => (
        <Item key={it.id} it={it} onChange={onChange} onOpenRecap={onOpenRecap} />
      ))}
      <div className="add-item">
        <input className="field grow" dir="auto" placeholder={owes === 'me' ? t('You promised them…') : t('They promised you…')} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
        <input className="field date" type="date" value={due} title={t("Due date (optional)")} onChange={(e) => setDue(e.target.value)} />
        <button className="icon" title={t("Add")} disabled={!text.trim()} onClick={add}>＋</button>
      </div>
      {done.length > 0 && (
        <button className="link" onClick={() => setShowDone((v) => !v)}>{showDone ? t('Hide done ({n})', { n: done.length }) : t('Show done ({n})', { n: done.length })}</button>
      )}
      {showDone && done.map((it) => <Item key={it.id} it={it} onChange={onChange} onOpenRecap={onOpenRecap} />)}
    </div>
  )
}

function Item({ it, onChange, onOpenRecap }: { it: ActionItem; onChange: () => void; onOpenRecap: (id: string) => void }) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(it.text)
  const set = async (patch: Partial<ActionItem>) => {
    await window.bar.people.saveItem({ id: it.id, ...patch })
    onChange()
  }
  const late = isOverdue(it)
  const picker = useRef<HTMLInputElement>(null)
  return (
    <div className={`todo${it.done ? ' done' : ''}${late ? ' late' : ''}`}>
      <input type="checkbox" checked={it.done} onChange={(e) => set({ done: e.target.checked })} title={it.done ? t('Mark as open') : t('Mark as done')} />
      {editing ? (
        <input
          className="field grow"
          dir="auto"
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={() => { setEditing(false); text.trim() && text !== it.text && set({ text }) }}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
      ) : (
        <span className="grow todo-text" dir={isArabic(it.text) ? 'rtl' : 'auto'} onDoubleClick={() => setEditing(true)} title={t("Double-click to edit")}>{it.text}</span>
      )}
      <span className={`due${late ? ' late' : ''}${it.due || it.dueText ? '' : ' none'}`} title={late ? t('Overdue. Click to change the date.') : t('Due date. Click to change it.')} onClick={() => picker.current?.showPicker?.()}>
        {late ? '⚠ ' : ''}{dueLabel(it) || t('date')}
        <input ref={picker} type="date" tabIndex={-1} value={it.due ?? ''} onChange={(e) => set({ due: e.target.value })} />
      </span>
      <button className="icon" title={it.owes === 'me' ? t('Move to "They owe you"') : t('Move to "You owe them"')} onClick={() => set({ owes: it.owes === 'me' ? 'them' : 'me' })}>⇄</button>
      {it.recapId && <button className="icon" title={t("Open the call this came from")} onClick={() => onOpenRecap(it.recapId!)}>↗</button>}
      <button className="icon" title={t("Delete")} onClick={() => window.bar.people.removeItem(it.id).then(onChange)}>✕</button>
    </div>
  )
}
