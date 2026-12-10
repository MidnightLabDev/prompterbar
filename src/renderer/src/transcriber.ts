import { useEffect, useState } from 'react'
import type { Recap, Segment } from './env'

// Keeps track of the transcription that is running, so it survives switching views.

export interface Job {
  id: string
  pct: number
  label: string
  live: Segment[] // lines as they come out of the engine
}

let job: Job | null = null
let lastError: { id: string; message: string } | null = null
const listeners = new Set<() => void>()
const doneListeners = new Set<(r: Recap) => void>()
const emit = () => listeners.forEach((l) => l())
let hooked = false

function hook(): void {
  if (hooked || !window.bar?.recaps) return
  hooked = true
  window.bar.recaps.onProgress((m) => {
    if (!job || m.id !== job.id) return
    if (m.stage === 'segment' && m.segment) job = { ...job, live: [...job.live, m.segment] }
    else job = { ...job, pct: m.pct ?? job.pct, label: m.label ?? job.label, live: m.stage === 'fallback' ? [] : job.live }
    emit()
  })
}

export function useJob(): { job: Job | null; error: { id: string; message: string } | null } {
  const [, force] = useState(0)
  useEffect(() => {
    hook()
    const l = () => force((n) => n + 1)
    listeners.add(l)
    return () => {
      listeners.delete(l)
    }
  }, [])
  return { job, error: lastError }
}

export function onTranscribed(cb: (r: Recap) => void): () => void {
  doneListeners.add(cb)
  return () => doneListeners.delete(cb)
}

export async function transcribe(id: string, model: string, language: string): Promise<void> {
  hook()
  if (job) return
  job = { id, pct: 0, label: 'Getting the speech engine ready…', live: [] }
  lastError = null
  emit()
  try {
    const res = await window.bar.recaps.transcribe(id, { model: model || undefined, language })
    if (res.error) lastError = { id, message: res.error }
    if (res.recap) doneListeners.forEach((l) => l(res.recap!))
  } catch (e: any) {
    lastError = { id, message: e?.message ?? String(e) }
  } finally {
    job = null
    emit()
  }
}

export function cancelTranscribe(): void {
  window.bar.recaps.cancel()
}

export function clearError(): void {
  lastError = null
  emit()
}

/** Transcribe straight away when the engine and model are already on this computer (no surprise downloads). */
export async function transcribeIfReady(id: string, model: string, language: string): Promise<boolean> {
  const info = await window.bar.recaps.info()
  const m = model || info.defaultModel
  if (info.supported && info.engine?.downloaded && info.models.find((x) => x.id === m)?.downloaded) {
    transcribe(id, m, language)
    return true
  }
  return false
}
