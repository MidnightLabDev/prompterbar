// AI script tools. You bring your own key (Claude, OpenAI, or any OpenAI-compatible service such
// as OpenRouter, Groq or a local Ollama). The key is encrypted with your system keychain and never
// leaves this computer except in requests to the service you picked. Nothing is sent until you press a button.
import { app, BrowserWindow, ipcMain } from 'electron'
import { decrypt, encrypt } from './secure'
import { join } from 'path'
import { existsSync, readFileSync, writeFileSync } from 'fs'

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

// ---------- What each button asks for ----------
export interface AiJob {
  task: 'write' | 'translate' | 'rewrite' | 'recap' | 'brief' | 'talking'
  input: string
  tone?: string // conversational | professional | energetic | calm | persuasive
  minutes?: number // target spoken length
  language?: string // 'English' | 'Arabic' | 'same'
  dialect?: string // for Arabic: Modern Standard, Gulf, Levantine, Egyptian
}

const RULES = `You write scripts that a person reads aloud from a teleprompter on a video call or recording.
Rules for every script:
- Output only the script text. No preamble, no notes, no markdown except the section lines below.
- Short sentences that are easy to say in one breath. Plain spoken words, no jargon unless the notes use it.
- No bullet points, tables, emojis, stage directions or bracketed notes.
- Write numbers, symbols and abbreviations the way they are said aloud.
- Split the script into a few sections. Start each section with its own line beginning with "# " and a 1 to 4 word title. The speaker uses these to jump around.
- Leave a blank line between paragraphs.`

function langLine(job: AiJob): string {
  const lang = job.language && job.language !== 'same' ? job.language : 'the same language as the input'
  const dialect = job.language === 'Arabic' && job.dialect ? ` Use ${job.dialect} Arabic.` : ''
  return `Write the script in ${lang}.${dialect}`
}

// Call recap: summary, decisions and action items from a transcript, in the transcript's language.
const RECAP_RULES = `You turn call transcripts into short, useful recaps.
Rules:
- Use only what is in the transcript. Never invent names, dates, numbers or decisions.
- Lines are labelled "You" (the person who recorded the call), "Them" or "Speaker 1", "Speaker 2"… (other people on the call), or with a person's name when known. Use real names only if they are in the labels or people say them.
- The transcript was made by speech recognition, so fix obvious mishearings silently, but do not guess at unclear parts.
- Output Markdown with exactly these three sections, in this order:
## Summary
3 to 6 short bullet points covering what the call was about and what matters.
## Decisions
One bullet per decision that was clearly agreed. If there were none, write one bullet saying so.
## Action items
One checkbox line per task: "- [ ] Task — Owner: name — Due: date". Leave out Owner or Due when the transcript does not say them. If there were none, write one bullet saying so.
- No preamble and nothing after the last section.`

// "Where we left off": a short brief before the next call with one person.
const BRIEF_RULES = `You help someone get ready for their next call with a person they talk to regularly.
You get their notes about the person, open action items and summaries or transcripts of their most recent calls.
Rules:
- Use only what is given. Never invent facts, names, dates or promises.
- "I" / "You" in the input is the user; "Them" is the other side.
- Be short: the user reads this in the minute before the call.
- Output Markdown with exactly these sections:
## Where we left off
2 to 4 bullets: what the last call(s) were about and where things stand now.
## Open items
Bullets for what the user still owes them and what they still owe the user, overdue first. If none, one bullet saying so.
## Bring up next
2 or 3 bullets: questions or topics worth raising, based only on the input.
- No preamble and nothing after the last section.`

// Talking points for a meeting on your calendar, from the invite and what you know about the people on it.
const TALKING_RULES = `You help someone prepare for a meeting that starts soon.
You get the calendar invite (title, time, people, description) and, for people they have notes on, open action items and summaries of recent calls.
Rules:
- Use only what is given. Never invent facts, names, dates or promises.
- "I" / "You" in the input is the user; "They" / "Them" is the other side.
- Be short: the user reads this in the minute before the meeting.
- Output Markdown with exactly these sections:
## Goal
One or two bullets: what this meeting is likely for, based on the invite and past calls. If unclear, say so.
## Talking points
3 to 6 bullets: what to raise, follow up on, or decide.
## Open items
What the user owes these people and what they owe the user, overdue first. If none, one bullet saying so.
## Questions to ask
2 or 3 bullets.
- No preamble and nothing after the last section.`

function recapLanguage(code?: string): string {
  if (!code || code === 'auto') return 'the same language as the transcript'
  const names: Record<string, string> = { en: 'English', ar: 'Arabic', fr: 'French', es: 'Spanish', de: 'German', tr: 'Turkish', ur: 'Urdu', hi: 'Hindi' }
  return names[code] ?? 'the same language as the transcript'
}

function build(job: AiJob): { system: string; user: string } {
  if (job.task === 'brief') {
    return {
      system: BRIEF_RULES,
      user: `Write the brief in ${recapLanguage(job.language)}, including the section headings.${job.tone === 'mixed' ? ' The calls switch between languages; use the language of the most recent call.' : ''}

${job.input}`
    }
  }
  if (job.task === 'talking') {
    return { system: TALKING_RULES, user: `Write the talking points in ${recapLanguage(job.language)}, including the section headings.

${job.input}` }
  }
  if (job.task === 'recap') {
    return {
      system: RECAP_RULES,
      user: `Write the recap in ${recapLanguage(job.language)}, including the section headings.

Transcript:
"""
${job.input}
"""`
    }
  }
  if (job.task === 'write') {
    const words = Math.round((job.minutes ?? 1) * 140)
    return {
      system: RULES,
      user: `Turn these notes into a teleprompter script.
Tone: ${job.tone ?? 'conversational'}.
Length: about ${job.minutes ?? 1} minute(s) spoken, roughly ${words} words.
${langLine(job)}
Keep every fact, name and number from the notes. Do not invent facts.

Notes:
"""
${job.input}
"""`
    }
  }
  if (job.task === 'translate') {
    const target = job.language === 'Arabic' ? `Arabic (${job.dialect || 'Modern Standard'})` : 'English'
    return {
      system: `You translate teleprompter scripts so they sound natural when spoken aloud, not like a word-for-word translation. Output only the translated script. Keep every line that starts with "#" as a section title, translated. Keep the paragraph breaks. Keep names, brands and numbers correct.`,
      user: `Translate this script into ${target}.

"""
${job.input}
"""`
    }
  }
  return {
    system: RULES,
    user: `Rewrite this script so it is easy and natural to read aloud. Keep the meaning, facts and roughly the same length.
Tone: ${job.tone ?? 'keep the current tone'}.
${langLine(job)}
Keep existing "#" section lines; add them if there are none.

"""
${job.input}
"""`
  }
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
