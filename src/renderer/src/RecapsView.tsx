import { langName, nativeName, t } from './i18n'
import { WHISPER_LANGS } from '../../shared/languages'
import { useEffect, useRef, useState } from 'react'
import type { PersonSummary, Recap, WhisperInfo } from './env'
import type { Settings } from './settings'
import { clock, Recording, useElapsed } from './recorder'
import { cancelTranscribe, clearError, findSpeakers, onTranscribed, transcribe, transcribeIfReady, useJob } from './transcriber'
import { IMPORT_TYPES, importFile } from './importer'
import RecapPeople from './RecapPeople'
import SendPanel from './SendPanel'
import { dateLine, isArabic, mdToHtml, toHtml, toMarkdown, toText, transcriptForAi, who } from './recapFormat'

interface Props {
  s: Settings
  update: (patch: Partial<Settings>) => void
  mics: MediaDeviceInfo[]
  recording: Recording | null
  onToggleRecord: () => void
  openId: string | null
  setOpenId: (id: string | null) => void
  info: WhisperInfo | null
  refreshInfo: () => void
  onOpenPerson: (id: string) => void
  onOpenSettings: (section: string) => void
}

/** Every language Whisper transcribes, by name in the app's language, with its own name beside it. */
function whisperOptions(): { id: string; label: string }[] {
  return Object.entries(WHISPER_LANGS)
    .map(([id, english]) => {
      const local = langName(id, english)
      const own = nativeName(id, english)
      return { id, label: own && own.toLowerCase() !== local.toLowerCase() ? `${local} · ${own}` : local }
    })
    .sort((a, b) => a.label.localeCompare(b.label))
}

/** A recap's language code as a name, e.g. 'ar' → Arabic. */
export const recapLangName = (code: string): string => langName(code, WHISPER_LANGS[code] ?? code)

export default function RecapsView(p: Props) {
  const { s, update, recording, info } = p
  const elapsed = useElapsed(recording)
  const [showSettings, setShowSettings] = useState(false)
  const isWin = window.bar?.platform === 'win32'

  // ---------- Import recordings you already have ----------
  const fileInput = useRef<HTMLInputElement>(null)
  const [imp, setImp] = useState<{ name: string; pct: number; label: string; left: number } | null>(null)
  const [impError, setImpError] = useState('')
  const [dragging, setDragging] = useState(false)
  const impCtl = useRef<AbortController | null>(null)
  const queue = useRef<File[]>([])
  const runImports = async () => {
    if (impCtl.current) return
    let lastId = ''
    while (queue.current.length) {
      const f = queue.current.shift()!
      const ctl = new AbortController()
      impCtl.current = ctl
      setImp({ name: f.name, pct: 0, label: t('Starting…'), left: queue.current.length })
      try {
        const r = await importFile(f, (pct, label) => setImp({ name: f.name, pct, label, left: queue.current.length }), ctl.signal)
        lastId = r.id
        setImpError('')
      } catch (e: any) {
        if (e?.message === 'Cancelled') queue.current = []
        else setImpError(`${f.name}: ${t(e?.message ?? String(e))}`)
      }
    }
    impCtl.current = null
    setImp(null)
    if (lastId) {
      p.setOpenId(lastId)
      transcribeIfReady(lastId, s.recapModel, s.recapLang).catch(() => {})
    }
  }
  const addFiles = (files: FileList | File[] | null | undefined) => {
    const list = [...(files ?? [])]
    if (!list.length) return
    queue.current.push(...list)
    runImports()
  }
  // Dropping a file anywhere on the window must never open it in place of the app.
  useEffect(() => {
    const stop = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes('Files')) e.preventDefault()
    }
    window.addEventListener('dragover', stop)
    window.addEventListener('drop', stop)
    return () => {
      window.removeEventListener('dragover', stop)
      window.removeEventListener('drop', stop)
    }
  }, [])

  return (
    <div
      className={dragging ? 'recaps dropping' : 'recaps'}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        addFiles(e.dataTransfer.files)
      }}
    >
      {dragging && <div className="drop-hint">{t("Drop audio or video files to import them")}</div>}
      <div className="controls recbar">
        {recording ? (
          <button className="rec-btn on" onClick={p.onToggleRecord} title={t("Stop recording (Ctrl+Alt+C)")}>{t("■ Stop")} <span className="mono">{clock(elapsed)}</span></button>
        ) : (
          <button className="rec-btn" onClick={p.onToggleRecord} title={t("Record a call (Ctrl+Alt+C)")}>{t("● Record")}</button>
        )}
        {isWin ? (
          <label className="check" title={t("Also record what you hear from the call (everything your computer plays)")}>
            <input type="checkbox" checked={s.recapCallAudio} disabled={!!recording} onChange={(e) => update({ recapCallAudio: e.target.checked })} />
            {t("Call audio")}
          </label>
        ) : (
          <span className="hint">{window.bar?.platform === 'darwin' ? t('Mac: your microphone only for now') : t('Microphone only')}</span>
        )}
        <select className="grow" value={s.micId} disabled={!!recording} onChange={(e) => update({ micId: e.target.value })} title={t("Microphone")}>
          <option value="">{t("Default microphone")}</option>
          {p.mics.map((m) => (
            <option key={m.deviceId} value={m.deviceId}>{m.label || t('Microphone')}</option>
          ))}
        </select>
        <button className="ghost" disabled={!!imp} title={t("Import a recording you already have: MP3, M4A, WAV, OGG, WebM, MP4 or MOV. You can also drag files here.")} onClick={() => fileInput.current?.click()}>{t("⤓ Import")}</button>
        <input ref={fileInput} type="file" multiple accept={IMPORT_TYPES} hidden onChange={(e) => { addFiles(e.target.files); e.target.value = '' }} />
        <button className={showSettings ? 'icon on' : 'icon'} title={t("Transcription settings")} onClick={() => { setShowSettings((v) => !v); p.refreshInfo() }}>⚙</button>
        <button className="icon" title={t("Open the folder where recaps are kept")} onClick={() => window.bar.recaps.reveal()}>📁</button>
      </div>
      {recording?.note && <div className="hint warn">{recording.note}</div>}
      {imp && (
        <div className="progress import-progress">
          <div className="controls">
            <span className="grow hint" dir="auto">{t('Importing {file}', { file: imp.name })}{imp.left ? ' ' + t('(+{n} more)', { n: imp.left }) : ''} · {imp.label}</span>
            <button className="ghost" onClick={() => impCtl.current?.abort()}>{t("Cancel")}</button>
          </div>
          <div className="bar"><div className="fill" style={{ width: `${imp.pct}%` }} /></div>
        </div>
      )}
      {impError && <div className="error" onClick={() => setImpError('')}>{impError}</div>}
      <div className="hint">{t("Recordings stay on this computer. Tell everyone on the call that you are recording; the law in many places requires it.")}</div>

      {showSettings && <TranscribeSettings s={s} update={update} info={info} onClose={() => setShowSettings(false)} />}

      {p.openId ? (
        <RecapPage key={p.openId} id={p.openId} s={s} info={info} onBack={() => p.setOpenId(null)} refreshInfo={p.refreshInfo} onOpenPerson={p.onOpenPerson} onOpenSettings={p.onOpenSettings} />
      ) : (
        <Library onOpen={p.setOpenId} recordingId={recording?.id ?? null} />
      )}
    </div>
  )
}

function TranscribeSettings({ s, update, info, onClose }: { s: Settings; update: Props['update']; info: WhisperInfo | null; onClose: () => void }) {
  if (!info) return <div className="panel hint">{t("Checking this computer…")}</div>
  if (!info.supported)
    return (
      <div className="panel">
        <div className="hint">{t("Transcription on Mac is coming soon. You can still record calls and keep notes.")}</div>
      </div>
    )
  const model = s.recapModel || info.defaultModel
  const langs = whisperOptions()
  return (
    <div className="panel">
      <div className="controls">
        <label className="grow">
          {t("Speech model")}
          <select className="grow" value={model} onChange={(e) => update({ recapModel: e.target.value })}>
            {info.models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label} · {m.size}{m.downloaded ? ' ✓' : ''}{m.id === info.defaultModel ? ' ' + t('(recommended)') : ''}
              </option>
            ))}
          </select>
        </label>
        <label title={t('The language spoken on the call. Pick one when a call is all in one language.')}>
          {t('Spoken language')}
          <select value={s.recapLang} onChange={(e) => update({ recapLang: e.target.value })}>
            <option value="auto">{t('Detect automatically')}</option>
            {langs.map((l) => (
              <option key={l.id} value={l.id}>{l.label}</option>
            ))}
          </select>
        </label>
        <label title={t('The language for recaps, briefs and talking points.')}>
          {t('Summaries in')}
          <select value={s.summaryLang} onChange={(e) => update({ summaryLang: e.target.value })}>
            <option value="auto">{t('Same as the call')}</option>
            {langs.map((l) => (
              <option key={l.id} value={l.id}>{l.label}</option>
            ))}
          </select>
        </label>
        <button className="icon" title={t("Close")} onClick={onClose}>✕</button>
      </div>
      <div className="hint">
        {t(info.models.find((m) => m.id === model)?.note ?? '')}. {t('Runs on your {device}', { device: t(info.engine?.label ?? '') })}
        {info.engine && !info.engine.downloaded && info.engine.size ? ' ' + t('(one-time {size} download of the speech engine)', { size: info.engine.size }) : ''}. {t("Models download once from Hugging Face; ✓ means it's already on this computer.")}
        {' '}{t('Pick a language when a call is all in one language; "Detect" listens to the start of the call.')}
      </div>
    </div>
  )
}

function Library({ onOpen, recordingId }: { onOpen: (id: string) => void; recordingId: string | null }) {
  const [q, setQ] = useState('')
  const [items, setItems] = useState<Recap[]>([])
  const [names, setNames] = useState<Record<string, string>>({})
  const load = () => window.bar.recaps.list(q).then(setItems).catch(() => setItems([]))
  useEffect(() => {
    window.bar.people
      ?.list('')
      .then((l) => setNames(Object.fromEntries(l.map((x) => [x.id, x.name]))))
      .catch(() => {})
  }, [])
  useEffect(() => {
    const timer = setTimeout(load, 150)
    return () => clearTimeout(timer)
  }, [q, recordingId])
  useEffect(() => onTranscribed(() => load()), [q])

  const remove = async (r: Recap) => {
    if (!confirm(t('Delete "{title}" and its recording?', { title: r.title }))) return
    await window.bar.recaps.remove(r.id)
    load()
  }

  return (
    <div className="library-list">
      <input className="field" placeholder={t("Search titles, notes and transcripts")} value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="items">
        {!items.length && <div className="empty hint">{q ? t('Nothing found.') : t('No recordings yet. Press ● Record when your call starts, or drop a recording here to import it.')}</div>}
        {items.map((r) => (
          <div key={r.id} className="item" onClick={() => r.status !== 'recording' && onOpen(r.id)}>
            <div className="grow">
              <div className="item-title" dir="auto">{r.title}</div>
              <div className="hint">
                {dateLine(r)}
                {r.people?.length ? ' · ' + t('with {names}', { names: r.people.map((x) => names[x]).filter(Boolean).join(', ') }) : ''}
                {' · '}{r.status === 'recording' ? t('recording now') : r.status === 'transcribing' ? t('transcribing') : r.status === 'done' ? (r.summary ? t('summarised') : t('transcribed')) : t('not transcribed yet')}
              </div>
            </div>
            {r.status !== 'recording' && (
              <button className="icon" title={t("Delete")} onClick={(e) => { e.stopPropagation(); remove(r) }}>🗑</button>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

function RecapPage({ id, s, info, onBack, refreshInfo, onOpenPerson, onOpenSettings }: { id: string; s: Settings; info: WhisperInfo | null; onBack: () => void; refreshInfo: () => void; onOpenPerson: (id: string) => void; onOpenSettings: (section: string) => void }) {
  const [sendTo, setSendTo] = useState<'notion' | 'linear' | null>(null)
  const [sendMenu, setSendMenu] = useState(false)
  const [r, setR] = useState<Recap | null>(null)
  const [title, setTitle] = useState('')
  const [notes, setNotes] = useState('')
  const { job, error } = useJob()
  const busy = job?.id === id
  const [aiText, setAiText] = useState('')
  const aiTextRef = useRef('')
  const [aiBusy, setAiBusy] = useState(false)
  const [aiError, setAiError] = useState('')
  const [note, setNote] = useState('')
  const aiJob = useRef<number | null>(null)

  const reload = () =>
    window.bar.recaps.get(id).then((x) => {
      setR(x)
      if (x) {
        setTitle(x.title)
        setNotes(x.notes ?? '')
      }
    })
  useEffect(() => {
    reload()
    const off = onTranscribed((x) => {
      if (x.id === id) setR(x)
      refreshInfo()
    })
    return () => {
      off()
      if (aiJob.current) window.bar.ai.cancel(aiJob.current)
    }
  }, [id])

  if (!r) return <div className="hint">{t("Loading…")}</div>

  const save = async (patch: Partial<Pick<Recap, 'title' | 'notes' | 'summary'>>) => {
    const x = await window.bar.recaps.update(id, patch)
    if (x) setR(x)
  }
  const flash = (msg: string) => {
    setNote(msg)
    setTimeout(() => setNote(''), 2500)
  }
  const current = (): Recap => ({ ...r, title, notes, summary: aiBusy ? aiText : r.summary })

  const model = s.recapModel || info?.defaultModel || ''
  const modelInfo = info?.models.find((m) => m.id === model)
  const needs = info?.supported
    ? [info.engine && !info.engine.downloaded && info.engine.size ? t('speech engine {size}', { size: info.engine.size }) : '', modelInfo && !modelInfo.downloaded ? t('{name} model {size}', { name: modelInfo.label, size: modelInfo.size }) : '']
        .filter(Boolean)
        .join(' + ')
    : ''

  const summarize = async () => {
    const cfg = await window.bar.ai.config()
    if (!cfg.hasKey) return setAiError(t('Set up AI first: open ✨ AI in the Script tab and add your key, or use Ollama for free and offline.'))
    setAiError('')
    setAiText('')
    aiTextRef.current = ''
    setAiBusy(true)
    window.bar.ai.onChunk((m) => {
      if (m.id !== aiJob.current) return
      aiTextRef.current += m.text
      setAiText(aiTextRef.current)
    })
    window.bar.ai.onDone((m) => {
      if (m.id !== aiJob.current) return
      aiJob.current = null
      setAiBusy(false)
      if (m.error) setAiError(t(m.error))
      else if (aiTextRef.current.trim()) save({ summary: aiTextRef.current.trim() })
    })
    aiJob.current = await window.bar.ai.run({ task: 'recap', input: transcriptForAi(r), language: s.summaryLang !== 'auto' ? s.summaryLang : r.language || 'auto' })
  }
  const stopAi = () => {
    if (aiJob.current) window.bar.ai.cancel(aiJob.current)
    aiJob.current = null
    setAiBusy(false)
  }

  const segments = busy ? job!.live : r.segments ?? []
  const summary = aiBusy || aiText ? aiText : r.summary ?? ''

  return (
    <div className="recap">
      <div className="controls">
        <button className="icon" onClick={onBack} title={t("All recordings")}>←</button>
        <input className="field grow title-field" dir="auto" value={title} onChange={(e) => setTitle(e.target.value)} onBlur={() => title.trim() && title !== r.title && save({ title: title.trim() })} />
      </div>
      <div className="hint">
        {dateLine(r)}
        {' · '}{r.source === 'imported' ? t('imported') : r.channels === 2 ? t('you + call audio') : t('microphone')}
        {r.language ? ` · ${recapLangName(r.language)}` : ''}
      </div>
      <RecapPeople recapId={id} version={`${r.segments?.length ?? 0}|${r.summary?.length ?? 0}|${r.notes?.length ?? 0}|${r.title}|${r.speakers?.at ?? 0}|${(r.people ?? []).join()}`} onOpenPerson={onOpenPerson} />
      {r.speakers && r.speakers.segCount === r.segments?.length && <SpeakerBar r={r} onChange={setR} />}

      <div className="controls">
        {busy ? (
          <button className="ghost" onClick={cancelTranscribe}>{t("Cancel")}</button>
        ) : (
          <button
            className={r.segments?.length ? 'ghost' : 'primary'}
            disabled={!info?.supported || !!job}
            title={needs ? t('First time only: downloads the {what}', { what: needs }) : t('Runs on this computer')}
            onClick={() => transcribe(id, model, s.recapLang)}
          >
            {r.segments?.length ? t('Transcribe again') : t('Transcribe')}
          </button>
        )}
        {aiBusy ? (
          <button className="ghost" onClick={stopAi}>{t("Stop")}</button>
        ) : (
          <button className="ghost ai-btn" disabled={!r.segments?.length || busy} onClick={summarize} title={t("Summary, decisions and action items, using the AI service you set up")}>
            {t("✨ Summarize")}
          </button>
        )}
        {!busy && !!r.segments?.length && window.bar.speakers && (
          <button className="ghost" disabled={!!job} onClick={() => findSpeakers(id)} title={t("Tell the voices apart (Speaker 1, 2…) and name people whose voice you named before. Runs on this computer; the first time it downloads a 53 MB voice model.")}>
            🗣 {r.speakers ? t('Speakers again') : t('Find speakers')}
          </button>
        )}
        <div className="spacer" />
        <button className="icon" title={t("Copy as Markdown (pastes into Notion)")} onClick={() => navigator.clipboard.writeText(toMarkdown(current())).then(() => flash(t('Copied as Markdown')))}>{t("⧉ MD")}</button>
        <button className="icon" title={t("Save as .md")} onClick={() => window.bar.recaps.saveFile(title, 'md', toMarkdown(current())).then((f) => f && flash(t('Saved')))}>.md</button>
        <button className="icon" title={t("Save as .txt")} onClick={() => window.bar.recaps.saveFile(title, 'txt', toText(current())).then((f) => f && flash(t('Saved')))}>.txt</button>
        <button className="icon" title={t("Save as PDF")} onClick={() => window.bar.recaps.pdf(id, title, toHtml(current())).then((f) => f && flash(t('PDF saved')))}>{t("PDF")}</button>
        <span className="picker">
          <button className={sendMenu ? 'icon on' : 'icon'} title={t("Send to Notion or Linear")} onClick={() => setSendMenu((v) => !v)}>↗</button>
          {sendMenu && (
            <div className="menu right" onMouseLeave={() => setSendMenu(false)}>
              <button onClick={() => { setSendTo('notion'); setSendMenu(false) }}>{t("Send to Notion")}</button>
              <button onClick={() => { setSendTo('linear'); setSendMenu(false) }}>{t("Send to Linear")}</button>
            </div>
          )}
        </span>
        <button className="icon" title={t("Play the recording")} onClick={() => window.bar.recaps.play(id)}>▶</button>
        <button className="icon" title={t("Show the files")} onClick={() => window.bar.recaps.reveal(id)}>📁</button>
        <button className="icon" title={t("Delete")} onClick={async () => { if (confirm(t('Delete "{title}" and its recording?', { title: r.title }))) { await window.bar.recaps.remove(id); onBack() } }}>🗑</button>
      </div>
      {note && <div className="ok">{note}</div>}
      {sendTo && <SendPanel key={sendTo} r={current()} service={sendTo} onClose={() => setSendTo(null)} onOpenSettings={() => { onOpenSettings(sendTo); setSendTo(null) }} />}
      {!r.segments?.length && !busy && needs && <div className="hint">{t('First time only: Transcribe downloads the {what}.', { what: needs })} {t('After that it works offline.')}</div>}
      {!info?.supported && info && <div className="hint">{t("Transcription on Mac is coming soon. The recording and your notes are saved.")}</div>}

      {busy && (
        <div className="progress">
          <div className="bar"><div className="fill" style={{ width: `${job!.pct}%` }} /></div>
          <div className="hint">{t(job!.label)}</div>
        </div>
      )}
      {error?.id === id && !busy && <div className="error" onClick={clearError}>{t(error.message)}</div>}
      {aiError && <div className="error" onClick={() => setAiError('')}>{aiError}</div>}

      <div className="recap-scroll">
        {summary && <div className="summary" dangerouslySetInnerHTML={{ __html: mdToHtml(summary) }} />}
        <textarea className="editor notes" dir="auto" placeholder={t("Your notes")} value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== (r.notes ?? '') && save({ notes })} />
        {segments.length > 0 && (
          <div className="transcript">
            {segments.map((g, i) => (
              <div key={i} className={`seg ${g.speaker ?? ''}${!busy && r.speakers?.labels[i] !== undefined && r.speakers.labels[i] >= 0 ? ` spk spk${r.speakers.labels[i] % 6}` : ''}`} dir={isArabic(g.text) ? 'rtl' : 'ltr'}>
                <span className="t">{clock(g.start)}</span>
                {!busy && who(r, i) ? <span className="who">{who(r, i)}</span> : g.speaker ? <span className="who">{g.speaker === 'you' ? t('You') : t('Them')}</span> : null}
                <span>{g.text}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

/** "Voices on this call": name each speaker (a person, or You), confirm voice matches. */
function SpeakerBar({ r, onChange }: { r: Recap; onChange: (r: Recap) => void }) {
  const [people, setPeople] = useState<PersonSummary[]>([])
  useEffect(() => {
    window.bar.people.list('').then(setPeople).catch(() => {})
  }, [r.id])
  const sp = r.speakers!
  const lines = (n: number) => sp.labels.filter((x) => x === n).length
  const set = async (n: number, value: string) => {
    const who = value === 'you' ? { you: true } : value ? { personId: value } : null
    const x = await window.bar.speakers.name(r.id, n, who)
    if (x) onChange(x)
  }
  if (!sp.list.length) return <div className="hint">{t("No clear voices found in this recording.")}</div>
  return (
    <div className="recap-people speakers">
      <span className="hint">{sp.scope === 'them' ? t('Voices on the call:') : t('Voices:')}</span>
      {sp.list.map((e) => (
        <span key={e.n} className={`chip spk spk${e.n % 6}${e.auto ? ' suggest' : ''}`} title={e.auto ? t('Sounds like {name} (match {pct}%). Pick the right person if this is wrong, or ✓ to confirm.', { name: e.name ?? '', pct: Math.round((e.score ?? 0) * 100) }) : t('Lines: {n}', { n: lines(e.n) })}>
          <span className="dot" />
          <select dir="auto" value={e.you ? 'you' : e.personId ?? ''} onChange={(ev) => set(e.n, ev.target.value)}>
            <option value="">{t('Speaker {n}', { n: e.n + 1 })}</option>
            {sp.scope === 'all' && <option value="you">{t("You")}</option>}
            {people.map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
          {e.auto && <button className="chip-ok" title={t("Yes, that's them (remember this voice)")} onClick={() => set(e.n, e.personId!)}>✓</button>}
        </span>
      ))}
      <span className="hint">{t("Name a voice once and PrompterBar recognises it in later calls.")}</span>
    </div>
  )
}
