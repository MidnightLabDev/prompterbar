import { t } from './i18n'
import { useEffect, useState } from 'react'
import { micConstraints } from './mic'

// Records a call: your microphone, plus the sound of the call on Windows.
// With both, the file is stereo (left = you, right = the call) so the transcript can tell who spoke.
// Audio is turned into 16 kHz samples here and written to disk by the main process. Nothing is uploaded.

export interface Recording {
  id: string
  started: number // performance.now() based start, for the timer
  startedAt: number // Date.now()
  callAudio: boolean // true when the call's sound is being recorded too
  note: string // why the call's sound isn't recorded, if it isn't
}

let current: (Recording & { stop: () => void }) | null = null
const listeners = new Set<(r: Recording | null) => void>()
const emit = () => listeners.forEach((l) => l(current))

export function getRecording(): Recording | null {
  return current
}

export function useRecording(): Recording | null {
  const [r, setR] = useState<Recording | null>(current)
  useEffect(() => {
    listeners.add(setR)
    return () => {
      listeners.delete(setR)
    }
  }, [])
  return r
}

/** Seconds since recording started, updated every half second. */
export function useElapsed(r: Recording | null): number {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!r) return
    const t = window.setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(t)
  }, [r])
  return r ? Math.max(0, Math.floor((now - r.startedAt) / 1000)) : 0
}

export function clock(seconds: number): string {
  const s = Math.floor(seconds % 60)
  const m = Math.floor(seconds / 60) % 60
  const h = Math.floor(seconds / 3600)
  const pad = (n: number) => String(n).padStart(2, '0')
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`
}

// The sound of the call (everything your computer plays). Windows only for now.
async function callAudio(): Promise<{ stream: MediaStream | null; note: string }> {
  if (window.bar?.platform !== 'win32') {
    return { stream: null, note: window.bar?.platform === 'darwin' ? t('On Mac only your microphone is recorded for now.') : t('Only your microphone is recorded on this system.') }
  }
  try {
    const s = await navigator.mediaDevices.getDisplayMedia({ audio: true, video: true })
    s.getVideoTracks().forEach((x) => x.stop()) // we only want the sound
    if (!s.getAudioTracks().length) return { stream: null, note: t('Could not get the call audio; recording your microphone only.') }
    return { stream: s, note: '' }
  } catch (e: any) {
    return { stream: null, note: t('Could not get the call audio ({error}); recording your microphone only.', { error: e?.message ?? e }) }
  }
}

export async function startRecording(micId: string, withCallAudio: boolean, meta?: Promise<{ title?: string; suggest?: string[] } | undefined>): Promise<Recording> {
  if (current) return current
  // Ask for the call audio first: it needs the click that started this.
  const call = withCallAudio ? await callAudio() : { stream: null, note: '' }
  let mic: MediaStream
  try {
    mic = await navigator.mediaDevices.getUserMedia({ audio: micConstraints(micId) })
  } catch (e) {
    call.stream?.getTracks().forEach((t) => t.stop())
    throw e
  }
  const channels = call.stream ? 2 : 1
  const id = await window.bar.recaps.start(channels, await meta)

  const ctx = new AudioContext({ sampleRate: 16000 })
  const merger = ctx.createChannelMerger(2)
  const micSrc = ctx.createMediaStreamSource(mic)
  micSrc.connect(merger, 0, 0)
  const callSrc = call.stream ? ctx.createMediaStreamSource(call.stream) : null
  callSrc?.connect(merger, 0, 1)
  const node = ctx.createScriptProcessor(4096, 2, 2)
  const toI16 = (v: number) => {
    const x = Math.max(-1, Math.min(1, v))
    return x < 0 ? x * 0x8000 : x * 0x7fff
  }
  node.onaudioprocess = (e) => {
    const left = e.inputBuffer.getChannelData(0)
    const right = e.inputBuffer.numberOfChannels > 1 ? e.inputBuffer.getChannelData(1) : left
    const n = left.length
    const out = new Int16Array(n * channels)
    if (channels === 2) {
      for (let i = 0; i < n; i++) {
        out[i * 2] = toI16(left[i])
        out[i * 2 + 1] = toI16(right[i])
      }
    } else {
      for (let i = 0; i < n; i++) out[i] = toI16(left[i])
    }
    window.bar.recaps.chunk(out.buffer)
  }
  merger.connect(node)
  node.connect(ctx.destination) // the node outputs silence; this just keeps it running

  current = {
    id,
    started: performance.now(),
    startedAt: Date.now(),
    callAudio: !!call.stream,
    note: call.note,
    stop: () => {
      node.onaudioprocess = null
      node.disconnect()
      merger.disconnect()
      micSrc.disconnect()
      callSrc?.disconnect()
      mic.getTracks().forEach((t) => t.stop())
      call.stream?.getTracks().forEach((t) => t.stop())
      ctx.close()
    }
  }
  emit()
  return current
}

export async function stopRecording(): Promise<string | null> {
  if (!current) return null
  const { id, stop } = current
  current = null
  stop()
  emit()
  await window.bar.recaps.stop()
  return id
}
