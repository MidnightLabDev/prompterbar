import { langName, setUiLang, t, tb } from './i18n'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { load, save, ScrollMode, Settings } from './settings'
import { advance, tokenise } from './follow'
import { languagesFor, startListening, voiceGap, VoiceHandle } from './voice'
import { listMics, MicMeter, startMeter } from './mic'
import { loadScripts, newId, readScriptFile, saveScripts, Script, titleOf } from './scripts'
import AiPanel from './AiPanel'
import RecapsView from './RecapsView'
import PeopleView from './PeopleView'
import { dueLabel, isOverdue } from './peopleFormat'
import { clock, startRecording, stopRecording, useElapsed, useRecording } from './recorder'
import { transcribe } from './transcriber'
import type { CallApp, PersonPage, WhisperInfo } from './env'
import MeetingPanel from './MeetingPanel'
import SettingsPanel from './SettingsPanel'
import { nextMeeting, untilText, useMeetings } from './meetings'

type Mode = 'edit' | 'prompt'

const MODES: ScrollMode[] = ['manual', 'talk', 'voice']
const modeLabel = (m: ScrollMode): string => (m === 'manual' ? t('Manual') : m === 'talk' ? t('Talk') : t('Voice'))
const modeTip = (m: ScrollMode): string =>
  m === 'manual' ? t('Scrolls at a fixed speed') : m === 'talk' ? t('Scrolls while you speak, pauses when you stop. Any language.') : t('Follows the exact words you say (23 languages, offline)')

export default function App() {
  const [s, setS] = useState<Settings>(load)
  setUiLang(s.uiLang)
  const [mode, setMode] = useState<Mode>('edit')
  const [playing, setPlaying] = useState(false)
  const [count, setCount] = useState(0) // countdown number on screen
  const [error, setError] = useState('')
  const [showAi, setShowAi] = useState(false)
  const [voicePacks, setVoicePacks] = useState<{ id: string; label: string; sizeMb: number }[]>([])
  useEffect(() => {
    window.bar.languages().then(setVoicePacks).catch(() => {})
  }, [])
  const [tab, setTab] = useState<'script' | 'recaps' | 'people'>('script')
  const [recapOpen, setRecapOpen] = useState<string | null>(null)
  const [personOpen, setPersonOpen] = useState<string | null>(null)
  const openRecap = (id: string) => {
    setRecapOpen(id)
    setTab('recaps')
  }
  const openPerson = (id: string) => {
    setPersonOpen(id)
    setTab('people')
  }
  const [whisper, setWhisper] = useState<WhisperInfo | null>(null)
  const [settingsOpen, setSettingsOpen] = useState<string | null>(null) // section to show, '' = top
  const [meetingOpen, setMeetingOpen] = useState<string | null | false>(false) // false = closed, null = list
  const { meetings, now, reload: reloadMeetings } = useMeetings()
  const next = nextMeeting(meetings, now)
  const recording = useRecording()
  const elapsed = useElapsed(recording)

  const scroller = useRef<HTMLDivElement>(null)
  const offset = useRef(0) // how far the script has scrolled, in px
  const last = useRef<number | null>(null)
  const sRef = useRef(s)
  sRef.current = s

  const update = useCallback(
    (patch: Partial<Settings>) =>
      setS((prev) => {
        const next = { ...prev, ...patch }
        save(next)
        return next
      }),
    []
  )

  // ---------- Saved scripts library ----------
  const [library, setLibrary] = useState<Script[]>(() => {
    const list = loadScripts()
    if (list.length) return list
    const first = { id: newId(), title: titleOf(s.script), text: s.script, updated: Date.now() }
    saveScripts([first])
    return [first]
  })
  useEffect(() => {
    if (!library.some((x) => x.id === s.currentId)) {
      const pick = library[0]
      update({ currentId: pick.id, script: pick.text })
    }
  }, [])

  const setLib = (list: Script[]) => {
    saveScripts(list)
    setLibrary(list)
  }
  const editScript = (text: string) => {
    update({ script: text })
    setLib(library.map((x) => (x.id === s.currentId ? { ...x, text, title: titleOf(text), updated: Date.now() } : x)))
  }
  const addScript = (text = '', title?: string) => {
    const item = { id: newId(), title: title ?? titleOf(text), text, updated: Date.now() }
    setLib([item, ...library])
    update({ currentId: item.id, script: text })
  }
  const pickScript = (id: string) => {
    const item = library.find((x) => x.id === id)
    if (item) update({ currentId: id, script: item.text })
  }
  const deleteScript = () => {
    if (!confirm(t('Delete this script?'))) return
    const rest = library.filter((x) => x.id !== s.currentId)
    if (rest.length) {
      setLib(rest)
      update({ currentId: rest[0].id, script: rest[0].text })
    } else {
      const blank = { id: newId(), title: t('Untitled script'), text: '', updated: Date.now() }
      setLib([blank])
      update({ currentId: blank.id, script: '' })
    }
  }
  // Replace the open script with an AI version, keeping the old one as a backup in the library.
  const replaceWithAi = (text: string) => {
    const cur = library.find((x) => x.id === s.currentId)
    const backup = cur ? [{ ...cur, id: newId(), title: t('{title} (before AI)', { title: cur.title }) }] : []
    setLib([...library.map((x) => (x.id === s.currentId ? { ...x, text, title: titleOf(text), updated: Date.now() } : x)), ...backup])
    update({ script: text })
  }
  const fileInput = useRef<HTMLInputElement>(null)
  const openFile = async (file?: File | null) => {
    if (!file) return
    try {
      const text = await readScriptFile(file)
      addScript(text, file.name.replace(/\.(txt|md|docx)$/i, ''))
      setError('')
    } catch (e: any) {
      setError(e?.message ?? String(e))
    }
  }

  // ---------- Words, jump points, voice-follow ----------
  const { tokens, words } = useMemo(() => tokenise(s.script), [s.script])
  // Lines that start with # are jump points.
  const { markerWords, markerSet } = useMemo(() => {
    const list: number[] = []
    const inMarker = new Set<number>()
    let lineStart = true
    let marking = false
    for (const tk of tokens) {
      if (tk.word < 0) {
        if (tk.text.includes('\n')) {
          lineStart = true
          marking = false
        }
        continue
      }
      if (lineStart && tk.text.startsWith('#')) {
        list.push(tk.word)
        marking = true
      }
      if (marking) inMarker.add(tk.word)
      lineStart = false
    }
    return { markerWords: list, markerSet: inMarker }
  }, [tokens])

  const [wordPos, setWordPos] = useState(0)
  const posRef = useRef(0)
  const [voiceStatus, setVoiceStatus] = useState('')
  const voice = useRef<VoiceHandle | null>(null)
  const wordEls = useRef<(HTMLSpanElement | null)[]>([])

  // ---------- Microphone level (meter, glow, Talk mode) ----------
  const [mics, setMics] = useState<MediaDeviceInfo[]>([])
  const [level, setLevel] = useState(0)
  const lastVoiceAt = useRef(0)
  const [testMic, setTestMic] = useState(false)
  // Voice set to Auto, but the script is in a language with no voice pack (e.g. Urdu): use Talk mode instead.
  const gap = useMemo(() => (s.scrollMode === 'voice' && s.voiceLang === 'auto' ? voiceGap(s.script) : ''), [s.scrollMode, s.voiceLang, s.script])
  const gapNote = gap ? t("Voice-follow can't read {language} yet — using Talk mode.", { language: langName(gap) }) : ''
  const scrollMode: ScrollMode = gap ? 'talk' : s.scrollMode
  const modeRef = useRef(scrollMode)
  modeRef.current = scrollMode
  const meterOn = (mode === 'edit' && testMic) || (mode === 'prompt' && playing && scrollMode !== 'manual')

  useEffect(() => {
    listMics().then(setMics).catch(() => setMics([]))
  }, [])

  useEffect(() => {
    if (!meterOn) {
      setLevel(0)
      return
    }
    let meter: MicMeter | null = null
    let stopped = false
    startMeter(s.micId, (l) => {
      setLevel(l)
      if (l > sRef.current.talkGate) lastVoiceAt.current = performance.now()
    })
      .then((m) => (stopped ? m.stop() : (meter = m)))
      .catch((e) => setError(t('Microphone: {error}', { error: e?.message ?? e })))
    return () => {
      stopped = true
      meter?.stop()
    }
  }, [meterOn, s.micId])

  // Keep window protection in sync with the setting.
  useEffect(() => window.bar?.setProtection(s.hidden), [s.hidden])

  // Resize the window when switching between edit and prompt (or fill a screen in studio mode).
  const [displays, setDisplays] = useState<{ id: number; label: string; primary: boolean }[]>([])
  const refreshDisplays = () => window.bar?.displays?.().then(setDisplays).catch(() => {})
  useEffect(() => {
    refreshDisplays()
  }, [])
  const studio = mode === 'prompt' && !!s.studioDisplay && displays.some((d) => d.id === s.studioDisplay)
  useEffect(() => window.bar?.setMode(mode, studio ? s.studioDisplay : undefined), [mode, studio, s.studioDisplay])
  const fontSize = studio ? s.studioFontSize : s.fontSize
  const changeFont = (d: number) => {
    const cur = sRef.current
    const isStudio = mode === 'prompt' && !!cur.studioDisplay
    if (isStudio) update({ studioFontSize: Math.min(200, Math.max(20, cur.studioFontSize + d * 2)) })
    else update({ fontSize: Math.min(96, Math.max(12, cur.fontSize + d)) })
  }

  // Clickers and foot pedals (Page Up / Page Down), only while prompting.
  useEffect(() => {
    window.bar?.clickerKeys?.(mode === 'prompt' && s.useClicker)
    return () => window.bar?.clickerKeys?.(false)
  }, [mode, s.useClicker])

  // ---------- Phone remote ----------
  const [remote, setRemote] = useState<{ url: string; qr: string } | null>(null)
  const [remoteOpen, setRemoteOpen] = useState(false)
  const [note, setNote] = useState('')
  const noteTimer = useRef(0)
  const openRemote = async () => {
    setRemoteOpen(true)
    const r = await window.bar.remote.start()
    if ('error' in r) {
      setRemoteOpen(false)
      return setError(t("Couldn't start the phone remote: {error}", { error: r.error }))
    }
    setRemote(r)
  }
  const stopRemote = () => {
    window.bar.remote.stop()
    setRemote(null)
    setRemoteOpen(false)
  }
  useEffect(() => {
    window.bar?.remote?.onMessage((msg) => {
      setNote(msg)
      window.clearTimeout(noteTimer.current)
      noteTimer.current = window.setTimeout(() => setNote(''), 12000)
    })
  }, [])
  // Tell the phone what's happening, about once a second.
  useEffect(() => {
    if (!remote) return
    const tick = () => {
      const el = scroller.current
      const cur = sRef.current
      const max = el ? el.scrollHeight - el.clientHeight : 0
      window.bar.remote.state({
        title: titleOf(cur.script),
        mode,
        playing: playingRef.current,
        speed: cur.speed,
        scrollMode: cur.scrollMode,
        progress: mode === 'prompt' && max > 0 ? Math.min(1, offset.current / max) : 0
      })
    }
    tick()
    const timer = window.setInterval(tick, 1000)
    return () => window.clearInterval(timer)
  }, [remote, mode])

  const applyOffset = () => {
    if (scroller.current) scroller.current.scrollTop = offset.current
  }

  // ---------- Smooth scrolling loop ----------
  useEffect(() => {
    if (!playing) {
      last.current = null
      return
    }
    let frame = 0
    const tick = (t: number) => {
      if (last.current !== null) {
        const dt = Math.min(0.1, (t - last.current) / 1000)
        const el = scroller.current
        const m = modeRef.current
        if (m === 'voice') {
          const target = wordEls.current[posRef.current] ?? wordEls.current[posRef.current - 1]
          if (el && target) {
            const goal = Math.max(0, target.offsetTop - el.clientHeight / 2 + target.offsetHeight / 2)
            offset.current += (goal - offset.current) * Math.min(1, dt * 4)
          }
        } else {
          const speaking = m === 'manual' || performance.now() - lastVoiceAt.current < 700
          if (speaking) offset.current += sRef.current.speed * dt
        }
        if (el && m !== 'voice') {
          const max = el.scrollHeight - el.clientHeight
          if (offset.current >= max) {
            offset.current = max
            setPlaying(false)
          }
        }
        applyOffset()
      }
      last.current = t
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [playing])

  // ---------- Voice-follow: listen while prompting ----------
  useEffect(() => {
    if (!(playing && scrollMode === 'voice')) return
    let cancelled = false
    const langs = languagesFor(s.script, s.voiceLang)
    startListening(
      langs,
      s.micId,
      (heard) => {
        const next = advance(words, posRef.current, heard)
        // With two languages listening at once, only move forward, so the quiet one can't pull you back.
        if (next !== posRef.current && (langs.length === 1 || next > posRef.current)) {
          posRef.current = next
          setWordPos(next)
        }
      },
      (st) => !cancelled && setVoiceStatus(st)
    )
      .then((h) => {
        if (cancelled) h.stop()
        else voice.current = h
      })
      .catch((err) => {
        setVoiceStatus(t('Voice-follow unavailable: {error}', { error: err?.message ?? err }))
        setPlaying(false)
      })
    return () => {
      cancelled = true
      voice.current?.stop()
      voice.current = null
      setVoiceStatus('')
    }
  }, [playing, scrollMode, s.voiceLang, s.micId, words, s.script])

  const [updateReady, setUpdateReady] = useState('')
  const [version, setVersion] = useState('')
  useEffect(() => {
    window.bar?.onUpdateReady?.((v) => setUpdateReady(v))
    window.bar?.appVersion?.().then(setVersion).catch(() => {})
  }, [])

  useEffect(() => {
    window.bar?.onModelProgress((pct) => setVoiceStatus(pct < 100 ? t('Downloading voice pack… {pct}%', { pct }) : t('Loading voice pack…')))
  }, [])

  // ---------- Start, countdown, restart, jump ----------
  const countTimer = useRef<number | null>(null)
  const cancelCountdown = () => {
    if (countTimer.current) clearInterval(countTimer.current)
    countTimer.current = null
    setCount(0)
  }
  const play = (withCountdown: boolean) => {
    cancelCountdown()
    const n = withCountdown ? sRef.current.countdown : 0
    if (!n) return setPlaying(true)
    setCount(n)
    let left = n
    countTimer.current = window.setInterval(() => {
      left -= 1
      if (left <= 0) {
        cancelCountdown()
        setPlaying(true)
      } else setCount(left)
    }, 1000)
  }
  const playingRef = useRef(playing)
  playingRef.current = playing
  const countRef = useRef(count)
  countRef.current = count
  const togglePlay = () => {
    if (countRef.current) return cancelCountdown()
    if (playingRef.current) setPlaying(false)
    else play(offset.current < 1) // count down only when starting from the top
  }

  const start = () => {
    posRef.current = 0
    setWordPos(0)
    offset.current = 0
    setMode('prompt')
    setTimeout(() => {
      applyOffset()
      play(true)
    }, 400)
  }

  const restart = () => {
    posRef.current = 0
    setWordPos(0)
    offset.current = 0
    applyOffset()
  }

  const jump = (dir: 1 | -1) => {
    const el = scroller.current
    if (!el || !markerWords.length) return
    const goalOf = (w: number) => {
      const span = wordEls.current[w]
      return span ? Math.max(0, span.offsetTop - el.clientHeight / 2 + span.offsetHeight / 2) : 0
    }
    const list = markerWords.map((w) => ({ w, goal: goalOf(w) }))
    const target = dir > 0 ? list.find((m) => m.goal > offset.current + 4) : [...list].reverse().find((m) => m.goal < offset.current - 4)
    if (!target) return
    offset.current = target.goal
    posRef.current = target.w
    setWordPos(target.w)
    applyOffset()
  }
  const jumpRef = useRef(jump)
  jumpRef.current = jump

  const changeSpeed = useCallback((delta: number) => {
    const next = Math.min(200, Math.max(5, sRef.current.speed + delta))
    update({ speed: next })
  }, [])

  const cycleMode = () => {
    const order: ScrollMode[] = ['manual', 'talk', 'voice']
    update({ scrollMode: order[(order.indexOf(sRef.current.scrollMode) + 1) % order.length] })
  }

  // ---------- Call recording ----------
  const refreshWhisper = () => window.bar?.recaps?.info().then(setWhisper).catch(() => {})
  useEffect(() => {
    refreshWhisper()
  }, [])
  const recBusy = useRef(false)
  const toggleRecord = async () => {
    if (recBusy.current) return
    recBusy.current = true
    try {
      if (recording) {
        const id = await stopRecording()
        if (!id) return
        setPlaying(false)
        cancelCountdown()
        setMode('edit')
        setTab('recaps')
        setRecapOpen(id)
        // Transcribe straight away when everything it needs is already on this computer.
        const info = await window.bar.recaps.info()
        setWhisper(info)
        const model = sRef.current.recapModel || info.defaultModel
        if (info.supported && info.engine?.downloaded && info.models.find((m) => m.id === model)?.downloaded) transcribe(id, model, sRef.current.recapLang)
      } else {
        // During a calendar meeting, the recording is named after it and the people on the invite are offered.
        const meta = window.bar.calendar
          ? window.bar.calendar
              .current()
              .then((m) => (m ? { title: m.title, suggest: m.attendees.map((a) => a.personId).filter(Boolean) as string[] } : undefined))
              .catch(() => undefined)
          : Promise.resolve(undefined)
        await startRecording(sRef.current.micId, sRef.current.recapCallAudio, meta)
        setError('')
      }
    } catch (e: any) {
      setError(t('Recording: {error}', { error: e?.message ?? e }))
    } finally {
      recBusy.current = false
    }
  }
  const toggleRecordRef = useRef(toggleRecord)
  toggleRecordRef.current = toggleRecord

  // ---------- "Call started in Zoom — Record?" ----------
  const [call, setCall] = useState<CallApp | null>(null)
  const recordingRef = useRef(recording)
  recordingRef.current = recording
  useEffect(() => {
    window.bar?.callDetect?.onDetected((a) => {
      if (!recordingRef.current) setCall(a)
    })
    window.bar?.callDetect?.onEnded((a) => setCall((c) => (c?.id === a.id ? null : c)))
  }, [])
  useEffect(() => {
    window.bar?.callDetect?.config(s.callDetect, s.callMuted).catch(() => {})
    if (!s.callDetect) setCall(null)
  }, [s.callDetect, s.callMuted.join('|')])
  useEffect(() => {
    if (recording) setCall(null)
  }, [recording])
  const muteCallApp = (id: string) => {
    update({ callMuted: [...new Set([...sRef.current.callMuted, id])] })
    setCall(null)
  }
  const callNudge = call && (
    <div className="call-nudge" role="alert">
      <span className="grow">{tb('📞 Call started in <b>{app}</b>. Record?', { app: call.label })}</span>
      <button className="rec-btn small" onClick={() => { setCall(null); toggleRecord() }}>{t("● Record")}</button>
      <button className="ghost" onClick={() => setCall(null)}>{t("Dismiss")}</button>
      <button className="link" onClick={() => muteCallApp(call.id)}>{t("Don't ask for {app}", { app: call.id })}</button>
    </div>
  )

  // ---------- Pinned person: their open items on the prompter ----------
  const [pinned, setPinned] = useState<PersonPage | null>(null)
  const loadPinned = () => {
    if (!s.pinnedPerson || !window.bar?.people) return setPinned(null)
    window.bar.people
      .get(s.pinnedPerson)
      .then((g) => {
        setPinned(g)
        if (!g) update({ pinnedPerson: '' })
      })
      .catch(() => setPinned(null))
  }
  useEffect(loadPinned, [s.pinnedPerson, mode, tab])
  const pinnedOpen = (pinned?.items ?? []).filter((x) => !x.done).sort((a, b) => Number(isOverdue(b)) - Number(isOverdue(a)) || (a.due ?? '9').localeCompare(b.due ?? '9'))
  const markDone = (id: string) => window.bar.people.saveItem({ id, done: true }).then(loadPinned)

  // Global keyboard shortcuts come from the main process.
  const shortcutRef = useRef<(a: string) => void>(() => {})
  shortcutRef.current = (action: string) => {
    if (action === 'toggle-play') togglePlay()
    if (action === 'faster') changeSpeed(5)
    if (action === 'slower') changeSpeed(-5)
    if (action === 'restart') restart()
    if (action === 'toggle-voice') cycleMode()
    if (action === 'next-mark') jumpRef.current(1)
    if (action === 'prev-mark') jumpRef.current(-1)
    if (action === 'toggle-record') toggleRecordRef.current()
    if (action === 'toggle-line') update({ showReadingLine: !sRef.current.showReadingLine })
    if (action === 'font-up') changeFont(2)
    if (action === 'font-down') changeFont(-2)
    if (action === 'nudge-up' || action === 'nudge-down') {
      const el = scroller.current
      offset.current = Math.max(0, offset.current + (action === 'nudge-up' ? -1 : 1) * (el ? el.clientHeight / 4 : 40))
      applyOffset()
    }
    if (action === 'clicker-next' || action === 'clicker-prev') {
      const dir = action === 'clicker-next' ? 1 : -1
      if (markerWords.length) jumpRef.current(dir)
      else {
        const el = scroller.current
        offset.current = Math.max(0, offset.current + dir * (el ? el.clientHeight * 0.6 : 80))
        applyOffset()
      }
    }
    if (action === 'start' && mode === 'edit' && sRef.current.script.trim()) start()
    if (action === 'toggle-edit') {
      setPlaying(false)
      cancelCountdown()
      setMode((m) => (m === 'edit' ? 'prompt' : 'edit'))
    }
  }
  useEffect(() => {
    window.bar?.onShortcut((action) => shortcutRef.current(action))
    // The record shortcut is run as a "user gesture", so it can ask for the call audio.
    ;(window as any).__barShortcut = (action: string) => shortcutRef.current(action)
  }, [])

  // Mouse wheel nudges the script while prompting.
  const onWheel = (e: React.WheelEvent) => {
    offset.current = Math.max(0, offset.current + e.deltaY * 0.5)
    applyOffset()
  }

  const shellStyle = { ['--alpha' as any]: s.opacity }
  const themeClass = `theme-${s.theme}`

  // ---------- Edit view ----------
  if (mode === 'edit') {
    return (
      <div className={`shell ${themeClass}`} style={shellStyle}>
        <div className="titlebar">
          <span className="brand">{t("PrompterBar")}</span>
          {version && <span className="ver">{t("v")}{version}</span>}
          <div className="segmented tabs">
            <button className={tab === 'script' ? 'on' : ''} onClick={() => setTab('script')}>{t("Script")}</button>
            <button className={tab === 'recaps' ? 'on' : ''} onClick={() => setTab('recaps')}>{t("Recaps")}</button>
            <button className={tab === 'people' ? 'on' : ''} onClick={() => setTab('people')}>{t("People")}</button>
          </div>
          <div className="spacer" />
          {next && (
            <button className="next-pill" dir="auto" title={t('{title}. Click for details, join link and talking points.', { title: next.title })} onClick={() => setMeetingOpen(next.key)}>
              {next.start <= now ? t('Now:') : t('Next:')} <span className="next-title">{next.title}</span> {untilText(next, now)}
            </button>
          )}
          {!next && meetings.length > 0 && (
            <button className="icon" title={t("Coming up on your calendar")} onClick={() => setMeetingOpen(null)}>📅</button>
          )}
          {recording && (
            <button className="rec-pill" onClick={toggleRecord} title={t("Recording. Click or press Ctrl+Alt+C to stop.")}>● {clock(elapsed)}</button>
          )}
          {updateReady && (
            <button className="ghost update" onClick={() => window.bar?.installUpdate()} title={t("Restart PrompterBar to finish updating")}>
              {t('Update to')} v{updateReady} ↻
            </button>
          )}
          <button className="icon" title={t("Settings: calendar, call detection, speakers, Notion and Linear, reading line")} onClick={() => setSettingsOpen('')}>⚙</button>
          <button className="icon" title={t("Move back under the camera")} onClick={() => window.bar?.recenter()}>⌖</button>
          <button className="icon" title={t("Quit")} onClick={() => window.bar?.quit()}>✕</button>
        </div>

        {callNudge}

        {tab === 'people' ? (
          <PeopleView openId={personOpen} setOpenId={setPersonOpen} onOpenRecap={openRecap} pinned={s.pinnedPerson} setPinned={(id) => update({ pinnedPerson: id, showPinned: true })} />
        ) : tab === 'recaps' ? (
          <RecapsView
            onOpenPerson={openPerson}
            onOpenSettings={(section) => setSettingsOpen(section)}
            s={s}
            update={update}
            mics={mics}
            recording={recording}
            onToggleRecord={toggleRecord}
            openId={recapOpen}
            setOpenId={setRecapOpen}
            info={whisper}
            refreshInfo={refreshWhisper}
          />
        ) : (
          <>
        <div className="controls library">
          <select className="grow" value={s.currentId} onChange={(e) => pickScript(e.target.value)} title={t("Your saved scripts")}>
            {library.map((x) => (
              <option key={x.id} value={x.id}>{x.title}</option>
            ))}
          </select>
          <button className="ghost" onClick={() => addScript('')}>{t("＋ New")}</button>
          <button className="ghost" onClick={() => fileInput.current?.click()}>{t("Open file…")}</button>
          <button className="ghost ai-btn" onClick={() => setShowAi(true)} title={t("Write, translate or rewrite with AI (your own key)")}>{t("✨ AI")}</button>
          <button className="ghost" onClick={deleteScript} title={t("Delete this script")}>🗑</button>
          <input ref={fileInput} type="file" accept=".txt,.md,.docx" hidden onChange={(e) => { openFile(e.target.files?.[0]); e.target.value = '' }} />
        </div>

        {pinned && (
          <div className="pinned-line hint">
            📌 <button className="link" dir="auto" onClick={() => openPerson(pinned.person.id)}>{pinned.person.name}</button>
            {' '}· {pinnedOpen.length ? t('Open items: {n}, shown on the prompter', { n: pinnedOpen.length }) : t('nothing open')}
            <button className="icon" title={t("Unpin")} onClick={() => update({ pinnedPerson: '' })}>✕</button>
          </div>
        )}

        <textarea
          className="editor"
          dir="auto"
          value={s.script}
          placeholder={t("Paste your script here, or drop a .txt or .docx file. Start a line with # to make a jump point.")}
          onChange={(e) => editScript(e.target.value)}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            if (e.dataTransfer.files.length) {
              e.preventDefault()
              openFile(e.dataTransfer.files[0])
            }
          }}
        />
        {error && <div className="error" onClick={() => setError('')}>{error}</div>}

        <div className="controls">
          <div className="segmented" role="radiogroup" aria-label={t("Scrolling")}>
            {MODES.map((m) => (
              <button key={m} title={modeTip(m)} className={s.scrollMode === m ? 'on' : ''} onClick={() => update({ scrollMode: m })}>
                {modeLabel(m)}
              </button>
            ))}
          </div>
          {s.scrollMode === 'voice' ? (
            <label>
              {t("Language")}
              <select value={s.voiceLang} onChange={(e) => update({ voiceLang: e.target.value })}>
                <option value="auto">{t("Auto (matches your script)")}</option>
                {voicePacks.map((v) => (
                  <option key={v.id} value={v.id}>{v.label} ({v.sizeMb} MB)</option>
                ))}
              </select>
            </label>
          ) : (
            <label>
              {t('Speed')} <input type="range" min={5} max={200} value={s.speed} onChange={(e) => update({ speed: +e.target.value })} />
            </label>
          )}
          {gap && (
            <label>
              {t('Speed')} <input type="range" min={5} max={200} value={s.speed} onChange={(e) => update({ speed: +e.target.value })} />
            </label>
          )}
          {scrollMode === 'talk' && (
            <label title={t("How loud counts as talking")}>
              {t('Sensitivity')} <input type="range" min={5} max={60} value={Math.round((0.65 - s.talkGate) * 100)} onChange={(e) => update({ talkGate: 0.65 - +e.target.value / 100 })} />
            </label>
          )}
        </div>
        {gapNote && <div className="hint warn" role="status">{gapNote}</div>}

        <div className="controls">
          <label className="grow">
            {t("Mic")}
            <select className="grow" value={s.micId} onChange={(e) => update({ micId: e.target.value })}>
              <option value="">{t("System default")}</option>
              {mics.map((m) => (
                <option key={m.deviceId} value={m.deviceId}>{m.label || t('Microphone')}</option>
              ))}
            </select>
          </label>
          <button className={testMic ? 'ghost on' : 'ghost'} onClick={() => setTestMic((v) => !v)}>{testMic ? t('Stop test') : t('Test mic')}</button>
          <div className="meter" title={t("Mic level. The line marks where Talk mode starts moving.")}>
            <div className="fill" style={{ width: `${Math.round(level * 100)}%`, background: level > s.talkGate ? 'var(--ok)' : 'var(--muted)' }} />
            <div className="gate" style={{ left: `${Math.round(s.talkGate * 100)}%` }} />
          </div>
        </div>

        <div className="controls">
          <label>
            {t('Size')} <input type="range" min={16} max={72} value={s.fontSize} onChange={(e) => update({ fontSize: +e.target.value })} />
          </label>
          <label>
            {t('Background')} <input type="range" min={30} max={100} value={Math.round(s.opacity * 100)} onChange={(e) => update({ opacity: +e.target.value / 100 })} />
          </label>
          <label>
            {t("Theme")}
            <select value={s.theme} onChange={(e) => update({ theme: e.target.value as Settings['theme'] })}>
              <option value="dark">{t("Dark")}</option>
              <option value="light">{t("Light")}</option>
              <option value="contrast">{t("High contrast")}</option>
            </select>
          </label>
          <label>
            {t("Countdown")}
            <select value={s.countdown} onChange={(e) => update({ countdown: +e.target.value })}>
              <option value={0}>{t("Off")}</option>
              <option value={3}>{t("3 s")}</option>
              <option value={5}>{t("5 s")}</option>
              <option value={10}>{t("10 s")}</option>
            </select>
          </label>
        </div>

        <div className="controls">
          <label className="check">
            <input type="checkbox" checked={s.hidden} onChange={(e) => update({ hidden: e.target.checked })} />
            {t("Hide from screen share")}
          </label>
          <label className="check">
            <input type="checkbox" checked={s.mirror} onChange={(e) => update({ mirror: e.target.checked })} />
            {t("Mirror text")}
          </label>
          <label className="check" title={t("For rigs that hang the screen upside down")}>
            <input type="checkbox" checked={s.flip} onChange={(e) => update({ flip: e.target.checked })} />
            {t("Upside down")}
          </label>
          <label className="check" title={t("The yellow line across the middle while reading (Ctrl+Alt+L)")}>
            <input type="checkbox" checked={s.showReadingLine} onChange={(e) => update({ showReadingLine: e.target.checked })} />
            {t("Show reading line")}
          </label>
          <div className="spacer" />
          <button className="primary" onClick={start} disabled={!s.script.trim()}>{t("Start ▶")}</button>
        </div>

        <div className="controls">
          <label title={t("Studio mode fills a whole screen: a second monitor or teleprompter glass. Mirror the text for glass.")}>
            {t("Show on")}
            <select value={displays.some((d) => d.id === s.studioDisplay) ? s.studioDisplay : 0} onFocus={refreshDisplays} onChange={(e) => update({ studioDisplay: +e.target.value })}>
              <option value={0}>{t("This bar (under the camera)")}</option>
              {displays.map((d) => (
                <option key={d.id} value={d.id}>{t('Full screen on {screen}', { screen: d.label })}</option>
              ))}
            </select>
          </label>
          <label className="check" title={t("Presentation clickers and foot pedals: Page Down moves on, Page Up goes back")}>
            <input type="checkbox" checked={s.useClicker} onChange={(e) => update({ useClicker: e.target.checked })} />
            {t("Clicker keys")}
          </label>
          <div className="spacer" />
          <button className={remote ? 'ghost on' : 'ghost'} onClick={() => (remote ? setRemoteOpen(true) : openRemote())} title={t("Control the prompter from your phone on the same Wi-Fi")}>{t("📱 Phone remote")}{remote ? ' · ' + t('on') : ''}</button>
        </div>

          </>
        )}
        {tab !== 'script' && error && <div className="error" onClick={() => setError('')}>{error}</div>}

        {meetingOpen !== false && (
          <MeetingPanel
            meetings={meetings}
            now={now}
            selected={meetingOpen}
            onSelect={setMeetingOpen}
            onClose={() => setMeetingOpen(false)}
            onOpenPerson={(id) => {
              setMeetingOpen(false)
              openPerson(id)
            }}
            onChanged={reloadMeetings}
            onOpenSettings={() => setSettingsOpen('calendar')}
          />
        )}
        {settingsOpen !== null && (
          <SettingsPanel
            s={s}
            update={update}
            focus={settingsOpen}
            onClose={() => {
              setSettingsOpen(null)
              reloadMeetings()
            }}
          />
        )}

        {remoteOpen && (
          <div className="ai remote-panel">
            <div className="ai-head">
              <span className="brand">{t("📱 Phone remote")}</span>
              <div className="spacer" />
              <button className="icon" title={t("Close (the remote keeps working)")} onClick={() => setRemoteOpen(false)}>✕</button>
            </div>
            {!remote ? (
              <div className="hint">{t("Starting…")}</div>
            ) : (
              <div className="remote-body">
                <img src={remote.qr} alt={t("QR code for the phone remote")} width={200} height={200} />
                <div className="remote-text">
                  <div>{t("Scan with your phone camera. Your phone must be on the same Wi-Fi as this computer.")}</div>
                  <div className="hint">{t("Play, pause, speed, jump, text size, and send a note to the screen. If Windows asks about network access, allow Private networks.")}</div>
                  <div className="remote-url" dir="ltr">{remote.url}</div>
                  <div className="controls">
                    <button className="ghost" onClick={() => navigator.clipboard.writeText(remote.url)}>{t("Copy link")}</button>
                    <button className="ghost" onClick={stopRemote}>{t("Turn off")}</button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {showAi && tab === 'script' && <AiPanel script={s.script} onClose={() => setShowAi(false)} onNew={(text) => addScript(text)} onReplace={replaceWithAi} write={s.aiWrite} translate={s.aiTranslate} onPrefs={update} />}

        {tab === 'script' && <div className="hint">{t("Ctrl+Alt+Space play/pause · Ctrl+Alt+↑↓ speed · Ctrl+Alt+←→ jump · Ctrl+Alt+R restart · Ctrl+Alt+E edit · Ctrl+Alt+V mode · Ctrl+Alt+C record · Ctrl+Alt+L reading line · Ctrl+Alt+H hide")}</div>}
      </div>
    )
  }

  // ---------- Prompt view ----------
  const glow = scrollMode !== 'manual' && playing ? level : 0
  return (
    <div className={`shell prompt ${themeClass}${studio ? ' studio' : ''}`} style={shellStyle}>
      <div className="dragstrip" title={t("Drag to move")} />
      <div className="glow" style={{ opacity: Math.min(1, glow * 1.4), transform: `scaleX(${0.2 + glow * 0.8})` }} />
      {s.showReadingLine && <div className="reading-line" />}
      <div className="scroller" ref={scroller} onWheel={onWheel} style={{ transform: s.flip ? 'scaleY(-1)' : undefined }}>
        <div className="script" dir="auto" style={{ fontSize, transform: s.mirror ? 'scaleX(-1)' : undefined }}>
          <div className="pad" />
          {tokens.map((tk, i) =>
            tk.word < 0 ? (
              tk.text
            ) : (
              <span
                key={i}
                ref={(el) => (wordEls.current[tk.word] = el)}
                className={[scrollMode === 'voice' && tk.word < wordPos ? 'said' : '', markerSet.has(tk.word) ? 'marker' : ''].join(' ').trim() || undefined}
              >
                {tk.text}
              </span>
            )
          )}
          <div className="pad" />
        </div>
      </div>
      {recording && <div className="rec-dot" title={t("Recording this call. Ctrl+Alt+C to stop.")}>{t("● REC")} {clock(elapsed)}</div>}
      {pinned && s.showPinned && (
        <div className="pin-card" title={t('Open items with {name}', { name: pinned.person.name })}>
          <div className="pin-head" dir="auto">📌 {pinned.person.name}</div>
          {!pinnedOpen.length && <div className="pin-item">{t("Nothing open")}</div>}
          {pinnedOpen.slice(0, 4).map((it) => (
            <label key={it.id} className={`pin-item${isOverdue(it) ? ' late' : ''}`} dir="auto">
              <input type="checkbox" onChange={() => markDone(it.id)} />
              <span><b>{it.owes === 'me' ? t('You:') : t('They:')}</b> {it.text}{dueLabel(it) ? ` · ${dueLabel(it)}` : ''}</span>
            </label>
          ))}
          {pinnedOpen.length > 4 && <div className="pin-item">{t('+{n} more', { n: pinnedOpen.length - 4 })}</div>}
        </div>
      )}
      {call && <div className="prompt-nudge">{callNudge}</div>}
      {count > 0 && <div className="countdown" onClick={cancelCountdown}>{count}</div>}
      {note && <div className="remote-note" dir="auto" onClick={() => setNote('')} style={{ transform: s.mirror ? 'scaleX(-1)' : undefined }}>📱 {note}</div>}
      {scrollMode === 'voice' && voiceStatus && <div className={voiceStatus === 'Listening' ? 'voice on' : 'voice'}>{voiceStatus === 'Listening' ? t('● Listening') : voiceStatus}</div>}
      {scrollMode === 'talk' && playing && <div className={glow > s.talkGate ? 'voice on' : 'voice'}>{gap ? gapNote + ' · ' : ''}{glow > s.talkGate ? t('● Talking') : t('Paused, waiting for you')}</div>}
      <div className="mini">
        <button className="icon" onClick={togglePlay} title={t("Play / pause")}>{playing || count ? '❚❚' : '▶'}</button>
        {scrollMode !== 'voice' && (
          <>
            <button className="icon" onClick={() => changeSpeed(-5)} title={t('Slower')}>−</button>
            <span className="speed">{s.speed}</span>
            <button className="icon" onClick={() => changeSpeed(5)} title={t('Faster')}>+</button>
          </>
        )}
        {markerWords.length > 0 && (
          <>
            <button className="icon" onClick={() => jump(-1)} title={t("Previous jump point")}>⤒</button>
            <button className="icon" onClick={() => jump(1)} title={t("Next jump point")}>⤓</button>
          </>
        )}
        <button className="icon" title={t('Mode: {mode}. Click to switch.', { mode: modeLabel(s.scrollMode) })} onClick={cycleMode}>
          {s.scrollMode === 'manual' ? '⏱' : s.scrollMode === 'talk' ? '💬' : '🎙'}
        </button>
        {pinned && (
          <button className={s.showPinned ? 'icon on' : 'icon'} title={s.showPinned ? t("Hide {name}'s open items", { name: pinned.person.name }) : t("Show {name}'s open items", { name: pinned.person.name })} onClick={() => update({ showPinned: !s.showPinned })}>👤</button>
        )}
        <button className={s.showReadingLine ? 'icon on' : 'icon'} title={s.showReadingLine ? t('Hide the reading line (Ctrl+Alt+L)') : t('Show the reading line (Ctrl+Alt+L)')} onClick={() => update({ showReadingLine: !s.showReadingLine })}>⎯</button>
        <button className="icon" onClick={() => changeFont(-2)} title={t("Smaller text")}>{t("A−")}</button>
        <button className="icon" onClick={() => changeFont(2)} title={t("Bigger text")}>{t("A+")}</button>
        <button className="icon" onClick={restart} title={t("Back to start")}>↺</button>
        <button className="icon" onClick={() => { setPlaying(false); cancelCountdown(); setMode('edit') }} title={t("Edit script")}>✎</button>
      </div>
    </div>
  )
}
