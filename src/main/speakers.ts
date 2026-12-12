// Speaker names: "Lena" instead of "Them". Voice fingerprints are worked out on this computer with the
// Vosk speaker model, lines are grouped into Speaker 1, 2…, and once you say who a speaker is, their
// voice is remembered (in people.json) so later recaps can name them by themselves.
import { BrowserWindow, ipcMain } from 'electron'
import { existsSync } from 'fs'
import { join } from 'path'
import { Worker } from 'worker_threads'
import { ensurePack, MODELS, packReady, voskLibDir } from './models'
import { read, wavOf, write, Recap } from './recaps'
import { peopleAll, setVoice, voiceprints } from './people'
import { cluster, matchSpeakers, SpeakerEntry, Speakers } from './speakerCore'

export const SPK_PACK = { name: 'vosk-model-spk-0.4', url: 'https://alphacephei.com/vosk/models/vosk-model-spk-0.4.zip', sizeMb: 13 }
// The speaker model needs a speech model to find where speech is; the small English one works for any language.
const BASE = MODELS.en

function speakerInfo() {
  const need = (packReady(SPK_PACK, 'final.ext.raw') ? 0 : SPK_PACK.sizeMb) + (packReady(BASE, 'am') ? 0 : BASE.sizeMb)
  return { ready: need === 0, downloadMb: need, libvosk: existsSync(voskLibDir()) }
}

let running: Worker | null = null

async function findSpeakers(id: string, send: (m: any) => void): Promise<Recap> {
  if (running) throw new Error('Already finding speakers in another recording.')
  const r = read(id) as Recap | null
  if (!r?.segments?.length) throw new Error('Transcribe the recording first.')
  const fill = (key: string, vars: Record<string, string | number>) => key.replace(/\{(\w+)\}/g, (_m, k) => String(vars[k] ?? ''))
  const progress = (pct: number, key: string, vars: Record<string, string | number> = {}) => send({ id, stage: 'speakers', pct, label: fill(key, vars), key, vars })
  const spk = await ensurePack(SPK_PACK, 'final.ext.raw', (p) => progress(p, 'Downloading the voice model ({mb} MB)… {pct}%', { mb: SPK_PACK.sizeMb, pct: p }))
  const base = await ensurePack(BASE, 'am', (p) => progress(p, 'Downloading the speech model it needs ({mb} MB)… {pct}%', { mb: BASE.sizeMb, pct: p }))
  const stereo = r.channels === 2
  const scope: Speakers['scope'] = stereo ? 'them' : 'all'
  const picked = r.segments.map((s, i) => ({ s, i })).filter(({ s }) => (stereo ? s.speaker === 'them' : true))
  progress(0, 'Listening for different voices… {pct}%', { pct: 0 })
  const vectors: ({ v: number[]; w: number } | null)[] = await new Promise((resolve, reject) => {
    const w = new Worker(join(__dirname, 'spkWorker.js'), {
      workerData: {
        libDir: voskLibDir(),
        modelPath: base,
        spkPath: spk,
        wav: wavOf(id),
        segments: picked.map(({ s }) => ({ start: s.start, end: s.end, ch: stereo ? 1 : 0 }))
      }
    })
    running = w
    w.on('message', (m) => {
      if (m.type === 'progress') progress(Math.round((m.done / m.total) * 100), 'Listening for different voices… {pct}%', { pct: Math.round((m.done / m.total) * 100) })
      else if (m.type === 'done') resolve(m.vectors)
      else if (m.type === 'error') reject(new Error(m.message))
    })
    w.on('error', reject)
    w.on('exit', (code) => code !== 0 && reject(new Error('Stopped')))
  }).finally(() => {
    running?.terminate()
    running = null
  }) as any
  const { labels, centroids, weights } = cluster(vectors)
  const all = r.segments.map(() => -1)
  picked.forEach(({ i }, k) => (all[i] = labels[k]))
  const people = peopleAll()
  const matches = matchSpeakers(centroids, voiceprints(id))
  const list: SpeakerEntry[] = centroids.map((c, n) => {
    const m = matches[n]
    const p = m ? people.find((x) => x.id === m.personId) : undefined
    return { n, c: c.map((x) => Math.round(x * 10000) / 10000), w: weights[n], ...(p ? { personId: p.id, name: p.name, auto: true, score: m!.score } : {}) }
  })
  const done = read(id) as Recap | null
  if (!done) throw new Error('Recording not found')
  done.speakers = { list, labels: all, scope, segCount: r.segments.length, at: Date.now() }
  // People recognised by voice are offered for "People on this call", not linked by themselves.
  const found = list.filter((x) => x.personId && !(done.people ?? []).includes(x.personId)).map((x) => x.personId!)
  if (found.length) done.suggest = [...new Set([...(done.suggest ?? []), ...found])]
  return write(done)
}


/** You say who speaker n is: a person, yourself, or nobody (clears it). */
function nameSpeaker(id: string, n: number, who: { personId?: string; you?: boolean } | null): Recap | null {
  const r = read(id) as Recap | null
  const e = r?.speakers?.list.find((x) => x.n === n)
  if (!r || !e) return null
  delete e.personId
  delete e.name
  delete e.you
  delete e.auto
  delete e.score
  if (who?.you) e.you = true
  const p = who?.personId ? peopleAll().find((x) => x.id === who.personId) : undefined
  if (p) {
    e.personId = p.id
    e.name = p.name
    if (!(r.people ?? []).includes(p.id)) r.people = [...(r.people ?? []), p.id]
  }
  // Only voices you named yourself are remembered; a "you" voice isn't kept.
  setVoice(id, n, p ? p.id : null, p ? e.c : null)
  return write(r)
}

export function registerSpeakerIpc(getWin: () => BrowserWindow | null): void {
  const send = (m: any) => getWin()?.webContents.send('recap-progress', m)
  ipcMain.handle('speakers-info', () => speakerInfo())
  ipcMain.handle('recap-speakers', async (_e, id: string) => {
    try {
      return { recap: await findSpeakers(id, send) }
    } catch (e: any) {
      return { error: e?.message === 'Stopped' ? '' : e?.message ?? String(e) }
    }
  })
  ipcMain.on('recap-speakers-cancel', () => running?.terminate())
  ipcMain.handle('recap-speaker-name', (_e, id: string, n: number, who: { personId?: string; you?: boolean } | null) => nameSpeaker(id, n, who))
}
