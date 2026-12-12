// AI script tools. You bring your own key (Claude, OpenAI, or any OpenAI-compatible service such
// as OpenRouter, Groq or a local Ollama). The key is encrypted with your system keychain and never
// leaves this computer except in requests to the service you picked. Nothing is sent until you press a button.
import { app, BrowserWindow, ipcMain } from 'electron'
import { decrypt, encrypt } from './secure'
import { join } from 'path'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { build, type AiJob } from './aiPrompts'

export type Provider = 'anthropic' | 'openai' | 'custom'

interface Stored {
  provider: Provider
  model: string
  baseUrl: string // for 'custom' only, e.g. http://localhost:11434/v1
  keys: Partial<Record<Provider, string>> // encrypted, base64
}

export interface PublicConfig {
  provider: Provider
  model: string
  baseUrl: string
  hasKey: boolean
}

const DEFAULT_MODEL: Record<Provider, string> = {
  anthropic: 'claude-sonnet-5-5',
  openai: '',
  custom: ''
}

const file = (): string => join(app.getPath('userData'), 'ai.json')

function read(): Stored {
  try {
    if (existsSync(file())) return { provider: 'anthropic', model: '', baseUrl: '', keys: {}, ...JSON.parse(readFileSync(file(), 'utf8')) }
  } catch {
    /* start fresh */
  }
  return { provider: 'anthropic', model: DEFAULT_MODEL.anthropic, baseUrl: '', keys: {} }
}
function write(s: Stored): void {
  writeFileSync(file(), JSON.stringify(s))
}

function publicConfig(s = read()): PublicConfig {
  // A local model (custom URL on localhost) needs no key.
  const local = s.provider === 'custom' && /localhost|127\.0\.0\.1/.test(s.baseUrl)
  return { provider: s.provider, model: s.model, baseUrl: s.baseUrl, hasKey: local || !!decrypt(s.keys[s.provider]) }
}

function openaiBase(s: Stored): string {
  if (s.provider === 'openai') return 'https://api.openai.com/v1'
  return (s.baseUrl || '').replace(/\/+$/, '')
}

async function errorText(res: Response): Promise<string> {
  let body = ''
  try {
    const j: any = await res.json()
    body = j?.error?.message ?? j?.message ?? JSON.stringify(j)
  } catch {
    /* no body */
  }
  if (res.status === 401 || res.status === 403) return 'The service rejected your key. Check it in AI settings.'
  if (res.status === 429) return 'The service says you are over your limit or out of credit. ' + body
  return `Error ${res.status}: ${body || res.statusText}`
}

async function listModels(s: Stored): Promise<string[]> {
  const key = decrypt(s.keys[s.provider])
  if (s.provider === 'anthropic') {
    // The list is paged; follow it to the end so every model shows.
    const ids: string[] = []
    let after = ''
    for (let page = 0; page < 20; page++) {
      const res = await fetch('https://api.anthropic.com/v1/models?limit=1000' + (after ? '&after_id=' + encodeURIComponent(after) : ''), {
        headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' }
      })
      if (!res.ok) throw new Error(await errorText(res))
      const j: any = await res.json()
      for (const m of j.data ?? []) if (m?.id && !ids.includes(m.id)) ids.push(m.id)
      if (!j.has_more || !j.last_id) break
      after = j.last_id
    }
    return ids
  }
  const base = openaiBase(s)
  if (!base) throw new Error('Add the service address first.')
  const res = await fetch(base + '/models', { headers: key ? { Authorization: `Bearer ${key}` } : {} })
  if (!res.ok) throw new Error(await errorText(res))
  const j: any = await res.json()
  const ids: string[] = (j.data ?? j.models ?? []).map((m: any) => m.id ?? m.name).filter(Boolean)
  // OpenAI lists embeddings, audio and image models too; keep the chat ones.
  return s.provider === 'openai' ? ids.filter((id) => /^(gpt|o\d|chatgpt)/.test(id) && !/audio|realtime|image|transcribe|tts|search/.test(id)).sort() : ids.sort()
}

// Read a server-sent-events stream and hand each data line to onData.
async function readSse(res: Response, onData: (data: string) => void, signal: AbortSignal): Promise<void> {
  const reader = res.body!.getReader()
  const dec = new TextDecoder()
  let buf = ''
  while (!signal.aborted) {
    const { done, value } = await reader.read()
    if (done) break
    buf += dec.decode(value, { stream: true })
    let nl: number
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim()
      buf = buf.slice(nl + 1)
      if (line.startsWith('data:')) onData(line.slice(5).trim())
    }
  }
}

async function stream(system: string, user: string, onText: (t: string) => void, signal: AbortSignal): Promise<void> {
  const s = read()
  const key = decrypt(s.keys[s.provider])
  const model = s.model || DEFAULT_MODEL[s.provider]
  if (!model) throw new Error('Pick a model in AI settings.')

  if (s.provider === 'anthropic') {
    if (!key) throw new Error('Add your Claude API key in AI settings.')
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model, max_tokens: 8000, stream: true, system, messages: [{ role: 'user', content: user }] })
    })
    if (!res.ok) throw new Error(await errorText(res))
    await readSse(
      res,
      (d) => {
        try {
          const j = JSON.parse(d)
          if (j.type === 'content_block_delta' && j.delta?.type === 'text_delta') onText(j.delta.text)
          if (j.type === 'error') throw new Error(j.error?.message ?? 'The service returned an error')
        } catch (e: any) {
          if (e?.message && !(e instanceof SyntaxError)) throw e
        }
      },
      signal
    )
    return
  }

  const base = openaiBase(s)
  if (!base) throw new Error('Add the service address in AI settings.')
  if (s.provider === 'openai' && !key) throw new Error('Add your OpenAI API key in AI settings.')
  const res = await fetch(base + '/chat/completions', {
    method: 'POST',
    signal,
    headers: { 'content-type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) },
    body: JSON.stringify({
      model,
      stream: true,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user }
      ]
    })
  })
  if (!res.ok) throw new Error(await errorText(res))
  await readSse(
    res,
    (d) => {
      if (d === '[DONE]') return
      try {
        const t = JSON.parse(d).choices?.[0]?.delta?.content
        if (t) onText(t)
      } catch {
        /* keep-alive or partial line */
      }
    },
    signal
  )
}

// ---------- IPC ----------
const running = new Map<number, AbortController>()
let nextId = 1

export function registerAiIpc(getWin: () => BrowserWindow | null): void {
  ipcMain.handle('ai-config', () => publicConfig())

  ipcMain.handle('ai-save', (_e, patch: { provider?: Provider; model?: string; baseUrl?: string; key?: string }) => {
    const s = read()
    if (patch.provider && patch.provider !== s.provider) {
      s.provider = patch.provider
      s.model = DEFAULT_MODEL[patch.provider]
    }
    if (patch.model !== undefined) s.model = patch.model
    if (patch.baseUrl !== undefined) s.baseUrl = patch.baseUrl.trim()
    if (patch.key !== undefined) {
      if (patch.key.trim()) s.keys[s.provider] = encrypt(patch.key.trim())
      else delete s.keys[s.provider]
    }
    write(s)
    return publicConfig(s)
  })

  ipcMain.handle('ai-models', async () => {
    try {
      return { models: await listModels(read()) }
    } catch (e: any) {
      return { error: e?.message ?? String(e) }
    }
  })

  ipcMain.handle('ai-run', (_e, job: AiJob) => {
    const id = nextId++
    const ctl = new AbortController()
    running.set(id, ctl)
    const { system, user } = build(job)
    stream(system, user, (text) => getWin()?.webContents.send('ai-chunk', { id, text }), ctl.signal)
      .then(() => getWin()?.webContents.send('ai-done', { id }))
      .catch((e: any) => {
        const error = ctl.signal.aborted ? '' : e?.cause?.code === 'ECONNREFUSED' ? 'Could not reach the service. Is it running?' : e?.message ?? String(e)
        getWin()?.webContents.send('ai-done', { id, error })
      })
      .finally(() => running.delete(id))
    return id
  })

  ipcMain.on('ai-cancel', (_e, id: number) => running.get(id)?.abort())
}
