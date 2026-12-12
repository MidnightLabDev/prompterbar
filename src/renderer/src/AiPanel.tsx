import { langName, t } from './i18n'
import { useEffect, useRef, useState } from 'react'
import type { AiConfig, AiJob, AiProvider } from './env'
import { findLang, isMostlyArabic, SCRIPT_LANGS, type LangChoice } from '../../shared/languages'

type Tab = 'write' | 'translate' | 'rewrite' | 'settings'

const TONES = ['conversational', 'professional', 'energetic', 'calm', 'persuasive']
const toneLabel = (x: string): string =>
  x === 'conversational' ? t('Conversational') : x === 'professional' ? t('Professional') : x === 'energetic' ? t('Energetic') : x === 'calm' ? t('Calm') : t('Persuasive')
const PROVIDERS: { id: AiProvider; label: string }[] = [
  { id: 'anthropic', label: 'Claude (Anthropic)' },
  { id: 'openai', label: 'OpenAI' },
  { id: 'custom', label: 'Other (OpenAI-compatible)' }
]

// Variant names in the menus (the AI gets a fuller description).
const variantLabel = (id: string): string =>
  ({
    American: t('American'), British: t('British'), Indian: t('Indian'),
    'Modern Standard': t('Modern Standard'), Gulf: t('Gulf'), Levantine: t('Levantine'), Egyptian: t('Egyptian'), Iraqi: t('Iraqi'), Maghrebi: t('Maghrebi'),
    Spain: t('Spain'), 'Latin America': t('Latin America'), France: t('France'), Canada: t('Canada'),
    Brazil: t('Brazil'), Portugal: t('Portugal'), Simplified: t('Simplified'), Traditional: t('Traditional')
  } as Record<string, string>)[id] ?? id

/** "العربية · Arabic": the name in the language itself, then in the app's language. */
export function langLabel(id: string): string {
  const l = findLang(id)
  if (!l) return id
  const local = langName(id, l.english)
  return local.toLowerCase() === l.native.toLowerCase() ? l.native : `${l.native} · ${local}`
}

/** Language menu for Write and Rewrite: same as input, every voice-follow language, or one you type. */
function LangPicker({ value, onChange, allowSame }: { value: LangChoice; onChange: (c: LangChoice) => void; allowSame?: boolean }) {
  const l = findLang(value.lang)
  return (
    <>
      <label>
        {t('Language')}
        <select value={value.lang} onChange={(e) => onChange({ lang: e.target.value, other: value.other })}>
          {allowSame && <option value="same">{t('Same as input')}</option>}
          {SCRIPT_LANGS.map((x) => (
            <option key={x.id} value={x.id}>{langLabel(x.id)}</option>
          ))}
          <option value="other">{t('Other…')}</option>
        </select>
      </label>
      {l?.variants && <VariantPicker value={value} onChange={onChange} />}
      {value.lang === 'other' && <OtherField value={value} onChange={onChange} />}
    </>
  )
}

function VariantPicker({ value, onChange }: { value: LangChoice; onChange: (c: LangChoice) => void }) {
  const l = findLang(value.lang)!
  return (
    <label>
      {l.id === 'ar' ? t('Dialect') : l.id === 'zh' ? t('Characters') : t('Variety')}
      <select value={value.variant ?? l.variants![0].id} onChange={(e) => onChange({ ...value, variant: e.target.value })}>
        {l.variants!.map((v) => (
          <option key={v.id} value={v.id}>{variantLabel(v.label)}</option>
        ))}
      </select>
    </label>
  )
}

function OtherField({ value, onChange }: { value: LangChoice; onChange: (c: LangChoice) => void }) {
  return (
    <input
      className="field"
      dir="auto"
      style={{ width: 170 }}
      autoFocus={!value.other}
      maxLength={60}
      placeholder={t('Type a language, e.g. Swahili')}
      value={value.other ?? ''}
      onChange={(e) => onChange({ ...value, other: e.target.value })}
    />
  )
}

interface Props {
  script: string
  onClose: () => void
  onNew: (text: string) => void
  onReplace: (text: string) => void
  write: LangChoice // last language for Write and Rewrite
  translate: LangChoice // last language to translate into
  onPrefs: (p: { aiWrite?: LangChoice; aiTranslate?: LangChoice }) => void
}

export default function AiPanel({ script, onClose, onNew, onReplace, write, translate, onPrefs }: Props) {
  const [cfg, setCfg] = useState<AiConfig | null>(null)
  const [tab, setTab] = useState<Tab>('write')
  const [notes, setNotes] = useState('')
  const [tone, setTone] = useState('conversational')
  const [minutes, setMinutes] = useState(1)
  const [language, setLanguageState] = useState<LangChoice>(write)
  // A script in Arabic goes into English by default; anything else into the language you picked last time.
  const [target, setTargetState] = useState<LangChoice>(isMostlyArabic(script) ? { lang: 'en' } : translate)
  const setLanguage = (c: LangChoice) => {
    setLanguageState(c)
    onPrefs({ aiWrite: c })
  }
  const setTarget = (c: LangChoice) => {
    setTargetState(c)
    onPrefs({ aiTranslate: c })
  }
  const asJob = (c: LangChoice) => ({ language: c.lang, variant: c.variant, other: c.lang === 'other' ? c.other ?? '' : undefined })
  const otherMissing = (c: LangChoice) => c.lang === 'other' && !(c.other ?? '').trim()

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
      if (m.error) setError(t(m.error))
    })
    return () => {
      if (jobId.current) window.bar.ai.cancel(jobId.current)
    }
  }, [])

  const run = async (job: AiJob) => {
    if (!job.input.trim()) return setError(job.task === 'write' ? t('Type or paste some notes first.') : t('Your script is empty.'))
    if (job.language === 'other' && !job.other?.trim()) return setError(t('Type the language you want first.'))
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
    setNote(t('Loading models…'))
    const r = await window.bar.ai.models()
    if (r.error) return setNote(r.error)
    setModels(r.models ?? [])
    setCustomModel(false)
    setNote(r.models?.length ? t('Models found: {n}', { n: r.models.length }) : t('No models found.'))
    // Keep the saved model if the service still offers it; otherwise pick the first one.
    if (cfg && r.models?.length && !r.models.includes(cfg.model)) save({ model: r.models[0] })
  }
  const saveKey = async () => {
    const c = await save({ key })
    setKey('')
    if (c.hasKey) {
      setNote(t('Key saved and encrypted on this computer.'))
      loadModels()
    }
  }

  const tonePicker = (withKeep = false) => (
    <label>
      {t("Tone")}
      <select value={tone} onChange={(e) => setTone(e.target.value)}>
        {withKeep && <option value="keep the current tone">{t('Keep current')}</option>}
        {TONES.map((x) => (
          <option key={x} value={x}>{toneLabel(x)}</option>
        ))}
      </select>
    </label>
  )

  return (
    <div className="ai">
      <div className="ai-head">
        <span className="brand">{t("✨ AI scripts")}</span>
        <div className="segmented">
          {(['write', 'translate', 'rewrite'] as Tab[]).map((x) => (
            <button key={x} className={tab === x ? 'on' : ''} onClick={() => setTab(x)} disabled={!cfg?.hasKey}>
              {x === 'write' ? t('Write from notes') : x === 'translate' ? t('Translate') : t('Rewrite for speaking')}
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
                  <option key={p.id} value={p.id}>{p.id === 'custom' ? t('Other (OpenAI-compatible)') : p.label}</option>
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
              <input className="field grow" type="password" value={key} placeholder={cfg.hasKey ? t('Saved. Paste a new one to replace it.') : t('Paste your key')} onChange={(e) => setKey(e.target.value)} />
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
                  {!models.includes(cfg.model) && <option value="">{cfg.model || t('Pick a model')}</option>}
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
            {cfg.provider === 'anthropic' && ' ' + t('Get a key at console.anthropic.com.')}
            {cfg.provider === 'openai' && ' ' + t('Get a key at platform.openai.com.')}
            {cfg.provider === 'custom' && ' ' + t('Free and offline: install Ollama and use http://localhost:11434/v1 (no key needed). Also works with OpenRouter (https://openrouter.ai/api/v1) and Groq (https://api.groq.com/openai/v1).')}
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
            <LangPicker value={language} onChange={setLanguage} allowSame />
            <div className="spacer" />
            <button className="primary" disabled={busy || otherMissing(language)} onClick={() => run({ task: 'write', input: notes, tone, minutes, ...asJob(language) })}>{t("Write ✨")}</button>
          </div>
        </div>
      )}

      {tab === 'translate' && (
        <div className="ai-body">
          <div className="hint">{t('Translates the script that is open now, so it sounds natural when spoken. The language it is in now is found automatically.')}</div>
          <div className="section-title">{t('Into')}</div>
          <div className="lang-grid" role="radiogroup" aria-label={t('Into')}>
            {SCRIPT_LANGS.map((x) => (
              <button key={x.id} role="radio" aria-checked={target.lang === x.id} className={target.lang === x.id ? 'on' : ''} onClick={() => setTarget({ lang: x.id, other: target.other })}>
                <span dir="auto">{x.native}</span>
                {langName(x.id, x.english).toLowerCase() !== x.native.toLowerCase() && <small>{langName(x.id, x.english)}</small>}
              </button>
            ))}
            <button role="radio" aria-checked={target.lang === 'other'} className={target.lang === 'other' ? 'on' : ''} onClick={() => setTarget({ lang: 'other', other: target.other })}>
              <span>{t('Other…')}</span>
              <small>{t('any language')}</small>
            </button>
          </div>
          <div className="controls">
            {findLang(target.lang)?.variants && <VariantPicker value={target} onChange={setTarget} />}
            {target.lang === 'other' && <OtherField value={target} onChange={setTarget} />}
            <div className="spacer" />
            <button className="primary" disabled={busy || otherMissing(target)} onClick={() => run({ task: 'translate', input: script, ...asJob(target) })}>{t("Translate ✨")}</button>
          </div>
        </div>
      )}

      {tab === 'rewrite' && (
        <div className="ai-body">
          <div className="hint">{t("Rewrites the script that is open now: shorter sentences, easier words, section jump points.")}</div>
          <div className="controls">
            {tonePicker(true)}
            <LangPicker value={language} onChange={setLanguage} allowSame />
            <div className="spacer" />
            <button className="primary" disabled={busy || otherMissing(language)} onClick={() => run({ task: 'rewrite', input: script, tone, ...asJob(language) })}>{t("Rewrite ✨")}</button>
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
