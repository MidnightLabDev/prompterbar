import { t } from './i18n'
const tr = t
import { useEffect, useRef, useState } from 'react'
import type { AiConfig, AiJob, AiProvider } from './env'

type Tab = 'write' | 'translate' | 'rewrite' | 'settings'

const TONES = ['conversational', 'professional', 'energetic', 'calm', 'persuasive']
const DIALECTS = ['Modern Standard', 'Gulf', 'Levantine', 'Egyptian']
const PROVIDERS: { id: AiProvider; label: string }[] = [
  { id: 'anthropic', label: 'Claude (Anthropic)' },
  { id: 'openai', label: 'OpenAI' },
  { id: 'custom', label: 'Other (OpenAI-compatible)' }
]

const hasArabic = (t: string) => /[\u0600-\u06FF]/.test(t)

interface Props {
  script: string
  onClose: () => void
  onNew: (text: string) => void
  onReplace: (text: string) => void
}

export default function AiPanel({ script, onClose, onNew, onReplace }: Props) {
  const [cfg, setCfg] = useState<AiConfig | null>(null)
  const [tab, setTab] = useState<Tab>('write')
  const [notes, setNotes] = useState('')
  const [tone, setTone] = useState('conversational')
  const [minutes, setMinutes] = useState(1)
  const [language, setLanguage] = useState('same')
  const [dialect, setDialect] = useState('Modern Standard')
  const [target, setTarget] = useState(hasArabic(script) ? 'English' : 'Arabic')

  const [output, setOutput] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const jobId = useRef<number | null>(null)

  // Settings form
  const [key, setKey] = useState('')
  const [models, setModels] = useState<string[]>([])
  const [customModel, setCustomModel] = useState(false)
  const [note, setNote] = useState('')

  useEffect(() => {
    window.bar.ai.config().then((c) => {
      setCfg(c)
      if (!c.hasKey) setTab('settings')
    })
    window.bar.ai.onChunk((m) => m.id === jobId.current && setOutput((o) => o + m.text))
    window.bar.ai.onDone((m) => {
      if (m.id !== jobId.current) return
      jobId.current = null
      setBusy(false)
      if (m.error) setError(m.error)
    })
    return () => {
      if (jobId.current) window.bar.ai.cancel(jobId.current)
    }
  }, [])

  const run = async (job: AiJob) => {
    if (!job.input.trim()) return setError(job.task === 'write' ? 'Type or paste some notes first.' : 'Your script is empty.')
    setError('')
    setOutput('')
    setBusy(true)
    jobId.current = await window.bar.ai.run(job)
  }
  const stop = () => {
    if (jobId.current) window.bar.ai.cancel(jobId.current)
    jobId.current = null
    setBusy(false)
  }

  const save = async (patch: Partial<AiConfig> & { key?: string }) => {
    const c = await window.bar.ai.save(patch)
    setCfg(c)
    return c
  }
  const loadModels = async () => {
    setNote('Loading models…')
    const r = await window.bar.ai.models()
    if (r.error) return setNote(r.error)
    setModels(r.models ?? [])
    setCustomModel(false)
    setNote(r.models?.length ? `${r.models.length} models found.` : 'No models found.')
    // Keep the saved model if the service still offers it; otherwise pick the first one.
    if (cfg && r.models?.length && !r.models.includes(cfg.model)) save({ model: r.models[0] })
  }
  const saveKey = async () => {
    const c = await save({ key })
    setKey('')
    if (c.hasKey) {
      setNote('Key saved and encrypted on this computer.')
      loadModels()
    }
  }

  const langPicker = (
    <>
      <label>
        {t("Language")}
        <select value={language} onChange={(e) => setLanguage(e.target.value)}>
          <option value="same">{t("Same as input")}</option>
          <option value="English">{t("English")}</option>
          <option value="Arabic">{t("العربية Arabic")}</option>
        </select>
      </label>
      {language === 'Arabic' && dialectPicker()}
    </>
  )
  function dialectPicker() {
    return (
      <label>
        {t("Dialect")}
        <select value={dialect} onChange={(e) => setDialect(e.target.value)}>
          {DIALECTS.map((d) => (
            <option key={d} value={d}>{d}</option>
          ))}
        </select>
      </label>
    )
  }
  const tonePicker = (withKeep = false) => (
    <label>
      {t("Tone")}
      <select value={tone} onChange={(e) => setTone(e.target.value)}>
        {withKeep && <option value="keep the current tone">{t("Keep current")}</option>}
        {TONES.map((t) => (
          <option key={t} value={t}>{t[0].toUpperCase() + t.slice(1)}</option>
        ))}
      </select>
    </label>
  )

  return (
    <div className="ai">
      <div className="ai-head">
        <span className="brand">{t("✨ AI scripts")}</span>
        <div className="segmented">
          {(['write', 'translate', 'rewrite'] as Tab[]).map((t) => (
            <button key={t} className={tab === t ? 'on' : ''} onClick={() => setTab(t)} disabled={!cfg?.hasKey}>
              {tr(t === 'write' ? 'Write from notes' : t === 'translate' ? 'Translate' : 'Rewrite for speaking')}
            </button>
          ))}
        </div>
        <div className="spacer" />
        <button className={tab === 'settings' ? 'icon on' : 'icon'} title={t("AI settings")} onClick={() => setTab('settings')}>⚙</button>
        <button className="icon" title={t("Close")} onClick={onClose}>✕</button>
      </div>

      {tab === 'settings' && cfg && (
        <div className="ai-body">
          <div className="controls">
            <label>
              {t("Service")}
              <select value={cfg.provider} onChange={(e) => { setModels([]); setNote(''); save({ provider: e.target.value as AiProvider }) }}>
                {PROVIDERS.map((p) => (
                  <option key={p.id} value={p.id}>{p.label}</option>
                ))}
              </select>
            </label>
            {cfg.hasKey && <span className="ok">{t("✓ Ready")}</span>}
          </div>
          {cfg.provider === 'custom' && (
            <div className="controls">
              <label className="grow">
                {t("Address")}
                <input className="field grow" placeholder={t("http://localhost:11434/v1")} defaultValue={cfg.baseUrl} onBlur={(e) => save({ baseUrl: e.target.value })} />
              </label>
            </div>
          )}
          <div className="controls">
            <label className="grow">
              {t("API key")}
              <input className="field grow" type="password" value={key} placeholder={cfg.hasKey ? tr('Saved. Paste a new one to replace it.') : tr('Paste your key')} onChange={(e) => setKey(e.target.value)} />
            </label>
            <button className="ghost" onClick={saveKey} disabled={!key.trim()}>{t("Save key")}</button>
          </div>
          <div className="controls">
            <label className="grow">
              {t("Model")}
              {models.length > 0 && !customModel ? (
                <select
                  className="field grow"
                  value={models.includes(cfg.model) ? cfg.model : ''}
                  onChange={(e) => {
                    if (e.target.value === '__other') return setCustomModel(true)
                    save({ model: e.target.value })
                  }}
                >
                  {!models.includes(cfg.model) && <option value="">{cfg.model || tr('Pick a model')}</option>}
                  {models.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                  <option value="__other">{t("Type another model name…")}</option>
                </select>
              ) : (
                <input className="field grow" value={cfg.model} placeholder={t("Type a model, or press Load models")} onChange={(e) => setCfg({ ...cfg, model: e.target.value })} onBlur={(e) => save({ model: e.target.value })} />
              )}
            </label>
            <button className="ghost" onClick={loadModels} disabled={!cfg.hasKey}>{t("Load models")}</button>
          </div>
          {note && <div className="hint">{note}</div>}
          <div className="hint">
            {t("Your key is encrypted with your system keychain and stays on this computer. Text is sent to the service you pick only when you press a button.")}
            {cfg.provider === 'anthropic' && ' ' + tr('Get a key at console.anthropic.com.')}
            {cfg.provider === 'openai' && ' ' + tr('Get a key at platform.openai.com.')}
            {cfg.provider === 'custom' && ' ' + tr('Free and offline: install Ollama and use http://localhost:11434/v1 (no key needed). Also works with OpenRouter (https://openrouter.ai/api/v1) and Groq (https://api.groq.com/openai/v1).')}
          </div>
          {cfg.hasKey && (
            <div className="controls">
              <div className="spacer" />
              <button className="primary" onClick={() => setTab('write')}>{t("Done")}</button>
            </div>
          )}
        </div>
      )}

      {tab === 'write' && (
        <div className="ai-body">
          <textarea className="editor small" dir="auto" value={notes} placeholder={t("Paste rough notes, bullet points or an outline. Any language.")} onChange={(e) => setNotes(e.target.value)} />
          <div className="controls">
            {tonePicker()}
            <label>
              {t("Length")}
              <select value={minutes} onChange={(e) => setMinutes(+e.target.value)}>
                <option value={0.5}>{t("30 s")}</option>
                <option value={1}>{t("1 min")}</option>
                <option value={2}>{t("2 min")}</option>
                <option value={3}>{t("3 min")}</option>
                <option value={5}>{t("5 min")}</option>
                <option value={10}>{t("10 min")}</option>
              </select>
            </label>
            {langPicker}
            <div className="spacer" />
            <button className="primary" disabled={busy} onClick={() => run({ task: 'write', input: notes, tone, minutes, language, dialect })}>{t("Write ✨")}</button>
          </div>
        </div>
      )}

      {tab === 'translate' && (
        <div className="ai-body">
          <div className="hint">{t("Translates the script that is open now, so it sounds natural when spoken.")}</div>
          <div className="controls">
            <label>
              {t("Into")}
              <select value={target} onChange={(e) => setTarget(e.target.value)}>
                <option value="English">{t("English")}</option>
                <option value="Arabic">{t("العربية Arabic")}</option>
              </select>
            </label>
            {target === 'Arabic' && dialectPicker()}
            <div className="spacer" />
            <button className="primary" disabled={busy} onClick={() => run({ task: 'translate', input: script, language: target, dialect })}>{t("Translate ✨")}</button>
          </div>
        </div>
      )}

      {tab === 'rewrite' && (
        <div className="ai-body">
          <div className="hint">{t("Rewrites the script that is open now: shorter sentences, easier words, section jump points.")}</div>
          <div className="controls">
            {tonePicker(true)}
            {langPicker}
            <div className="spacer" />
            <button className="primary" disabled={busy} onClick={() => run({ task: 'rewrite', input: script, tone, language, dialect })}>{t("Rewrite ✨")}</button>
          </div>
        </div>
      )}

      {tab !== 'settings' && (output || busy || error) && (
        <div className="ai-out">
          <textarea className="editor small" dir="auto" value={output} placeholder={t("Writing…")} onChange={(e) => setOutput(e.target.value)} />
          {error && <div className="error" onClick={() => setError('')}>{error}</div>}
          <div className="controls">
            {busy ? (
              <button className="ghost" onClick={stop}>{t("Stop")}</button>
            ) : (
              output && (
                <>
                  <button className="ghost" onClick={() => navigator.clipboard.writeText(output)}>{t("Copy")}</button>
                  <div className="spacer" />
                  {tab !== 'write' && <button className="ghost" onClick={() => { onReplace(output.trim()); onClose() }}>{t("Replace this script")}</button>}
                  <button className="primary" onClick={() => { onNew(output.trim()); onClose() }}>{t("Save as new script")}</button>
                </>
              )
            )}
          </div>
        </div>
      )}
    </div>
  )
}
