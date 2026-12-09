import { useCallback, useEffect, useRef, useState } from 'react'
import { load, save, Settings } from './settings'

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
        offset.current += sRef.current.speed * dt
        const el = scroller.current
        if (el) {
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

  const start = () => {
    offset.current = 0
    setMode('prompt')
    setTimeout(() => {
      applyOffset()
      setPlaying(true)
    }, 400)
  }

  const restart = () => {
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
          <label>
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

        <div className="hint">Ctrl+Alt+Space play/pause · Ctrl+Alt+↑↓ speed · Ctrl+Alt+R restart · Ctrl+Alt+E edit · Ctrl+Alt+H hide</div>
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
          {s.script}
          <div className="pad" />
        </div>
      </div>
      <div className="mini">
        <button className="icon" onClick={() => setPlaying((p) => !p)}>{playing ? '❚❚' : '▶'}</button>
        <button className="icon" onClick={() => changeSpeed(-5)}>−</button>
        <span className="speed">{s.speed}</span>
        <button className="icon" onClick={() => changeSpeed(5)}>+</button>
        <button className="icon" onClick={restart} title="Back to start">↺</button>
        <button className="icon" onClick={() => { setPlaying(false); setMode('edit') }} title="Edit script">✎</button>
      </div>
    </div>
  )
}
