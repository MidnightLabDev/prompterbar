import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { load, save, Settings } from './settings'
import { advance, tokenise } from './follow'
import { languagesFor, startListening, VoiceHandle } from './voice'

type Mode = 'edit' | 'prompt'

export default function App() {
  const [s, setS] = useState<Settings>(load)
  const [mode, setMode] = useState<Mode>('edit')
  const [playing, setPlaying] = useState(false)

  const scroller = useRef<HTMLDivElement>(null)
  const offset = useRef(0) // how far the script has scrolled, in px
  const last = useRef<number | null>(null)
  const sRef = useRef(s)
  sRef.current = s

  // Voice-follow state
  const { tokens, words } = useMemo(() => tokenise(s.script), [s.script])
  const [wordPos, setWordPos] = useState(0)
  const posRef = useRef(0)
  const [voiceStatus, setVoiceStatus] = useState('')
  const voice = useRef<VoiceHandle | null>(null)
  const wordEls = useRef<(HTMLSpanElement | null)[]>([])

  const update = (patch: Partial<Settings>) =>
    setS((prev) => {
      const next = { ...prev, ...patch }
      save(next)
      return next
    })

  // Keep window protection in sync with the setting.
  useEffect(() => window.bar?.setProtection(s.hidden), [s.hidden])

  // Resize the window when switching between edit and prompt.
  useEffect(() => window.bar?.setMode(mode), [mode])

  const applyOffset = () => {
    if (scroller.current) scroller.current.scrollTop = offset.current
  }

  // Smooth scrolling loop.
  useEffect(() => {
    if (!playing) {
      last.current = null
      return
    }
    let frame = 0
    const tick = (t: number) => {
      if (last.current !== null) {
        const dt = (t - last.current) / 1000
        const el = scroller.current
        if (sRef.current.followVoice) {
          const target = wordEls.current[posRef.current] ?? wordEls.current[posRef.current - 1]
          if (el && target) {
            const goal = Math.max(0, target.offsetTop - el.clientHeight / 2 + target.offsetHeight / 2)
            offset.current += (goal - offset.current) * Math.min(1, dt * 4)
          }
        } else {
          offset.current += sRef.current.speed * dt
        }
        if (el && !sRef.current.followVoice) {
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

  // Listen to the microphone while prompting in voice-follow mode.
  useEffect(() => {
    if (!(playing && s.followVoice)) return
    let cancelled = false
    const langs = languagesFor(s.script, s.voiceLang)
    startListening(
      langs,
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
        setVoiceStatus(`Voice-follow unavailable: ${err?.message ?? err}`)
        setPlaying(false)
      })
    return () => {
      cancelled = true
      voice.current?.stop()
      voice.current = null
      setVoiceStatus('')
    }
  }, [playing, s.followVoice, s.voiceLang, words, s.script])

  useEffect(() => {
    window.bar?.onModelProgress((pct) => setVoiceStatus(pct < 100 ? `Downloading voice pack… ${pct}%` : 'Loading voice pack…'))
  }, [])

  const start = () => {
    posRef.current = 0
    setWordPos(0)
    offset.current = 0
    setMode('prompt')
    setTimeout(() => {
      applyOffset()
      setPlaying(true)
    }, 400)
  }

  const restart = () => {
    posRef.current = 0
    setWordPos(0)
    offset.current = 0
    applyOffset()
  }

  const changeSpeed = useCallback((delta: number) => {
    const next = Math.min(200, Math.max(5, sRef.current.speed + delta))
    update({ speed: next })
  }, [])

  // Global keyboard shortcuts come from the main process.
  useEffect(() => {
    window.bar?.onShortcut((action) => {
      if (action === 'toggle-play') setPlaying((p) => !p)
      if (action === 'faster') changeSpeed(5)
      if (action === 'slower') changeSpeed(-5)
      if (action === 'restart') restart()
      if (action === 'toggle-voice') update({ followVoice: !sRef.current.followVoice })
      if (action === 'toggle-edit') {
        setPlaying(false)
        setMode((m) => (m === 'edit' ? 'prompt' : 'edit'))
      }
    })
  }, [changeSpeed])

  // Mouse wheel nudges the script while prompting.
  const onWheel = (e: React.WheelEvent) => {
    offset.current = Math.max(0, offset.current + e.deltaY * 0.5)
    applyOffset()
  }

  const bg = `rgba(12, 12, 14, ${s.opacity})`

  if (mode === 'edit') {
    return (
      <div className="shell" style={{ background: bg }}>
        <div className="titlebar">
          <span className="brand">PrompterBar</span>
          <div className="spacer" />
          <button className="icon" title="Move back under the camera" onClick={() => window.bar?.recenter()}>⌖</button>
          <button className="icon" title="Quit" onClick={() => window.bar?.quit()}>✕</button>
        </div>

        <textarea
          className="editor"
          dir="auto"
          value={s.script}
          placeholder="Paste your script here…"
          onChange={(e) => update({ script: e.target.value })}
        />

        <div className="controls">
          <label>
            Size <input type="range" min={16} max={64} value={s.fontSize} onChange={(e) => update({ fontSize: +e.target.value })} />
          </label>
          <label className="check">
            <input type="checkbox" checked={s.followVoice} onChange={(e) => update({ followVoice: e.target.checked })} />
            Follow my voice
          </label>
          <label style={{ opacity: s.followVoice ? 1 : 0.4 }}>
            Voice language{' '}
            <select value={s.voiceLang} onChange={(e) => update({ voiceLang: e.target.value })}>
              <option value="auto">Auto (matches your script)</option>
              <option value="en">English (40 MB)</option>
              <option value="ar">العربية Arabic (318 MB)</option>
            </select>
          </label>
          <label style={{ opacity: s.followVoice ? 0.4 : 1 }}>
            Speed <input type="range" min={5} max={200} value={s.speed} onChange={(e) => update({ speed: +e.target.value })} />
          </label>
          <label>
            Background <input type="range" min={30} max={100} value={Math.round(s.opacity * 100)} onChange={(e) => update({ opacity: +e.target.value / 100 })} />
          </label>
        </div>

        <div className="controls">
          <label className="check">
            <input type="checkbox" checked={s.hidden} onChange={(e) => update({ hidden: e.target.checked })} />
            Hide from screen share
          </label>
          <label className="check">
            <input type="checkbox" checked={s.mirror} onChange={(e) => update({ mirror: e.target.checked })} />
            Mirror text
          </label>
          <div className="spacer" />
          <button className="primary" onClick={start} disabled={!s.script.trim()}>Start ▶</button>
        </div>

        <div className="hint">Ctrl+Alt+Space play/pause · Ctrl+Alt+↑↓ speed · Ctrl+Alt+R restart · Ctrl+Alt+E edit · Ctrl+Alt+V voice · Ctrl+Alt+H hide</div>
      </div>
    )
  }

  return (
    <div className="shell prompt" style={{ background: bg }}>
      <div className="dragstrip" />
      <div className="reading-line" />
      <div className="scroller" ref={scroller} onWheel={onWheel}>
        <div
          className="script"
          dir="auto"
          style={{ fontSize: s.fontSize, transform: s.mirror ? 'scaleX(-1)' : undefined }}
        >
          <div className="pad" />
          {tokens.map((tk, i) =>
            tk.word < 0 ? (
              tk.text
            ) : (
              <span
                key={i}
                ref={(el) => (wordEls.current[tk.word] = el)}
                className={s.followVoice && tk.word < wordPos ? 'said' : undefined}
              >
                {tk.text}
              </span>
            )
          )}
          <div className="pad" />
        </div>
      </div>
      {s.followVoice && voiceStatus && <div className={voiceStatus === 'Listening' ? 'voice on' : 'voice'}>{voiceStatus === 'Listening' ? '● Listening' : voiceStatus}</div>}
      <div className="mini">
        <button className="icon" onClick={() => setPlaying((p) => !p)}>{playing ? '❚❚' : '▶'}</button>
        {!s.followVoice && (
          <>
            <button className="icon" onClick={() => changeSpeed(-5)}>−</button>
            <span className="speed">{s.speed}</span>
            <button className="icon" onClick={() => changeSpeed(5)}>+</button>
          </>
        )}
        <button className="icon" title="Follow my voice" onClick={() => update({ followVoice: !s.followVoice })}>{s.followVoice ? '🎙' : '⏱'}</button>
        <button className="icon" onClick={restart} title="Back to start">↺</button>
        <button className="icon" onClick={() => { setPlaying(false); setMode('edit') }} title="Edit script">✎</button>
      </div>
    </div>
  )
}
