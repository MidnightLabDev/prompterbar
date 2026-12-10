// Telling voices apart: grouping transcript lines by who said them, from voice "fingerprints"
// (x-vectors from the Vosk speaker model). No Electron, so it can be tested on its own.

export type Vec = number[]

export function norm(v: Vec): Vec {
  let s = 0
  for (const x of v) s += x * x
  const n = Math.sqrt(s) || 1
  return v.map((x) => x / n)
}

export function cosine(a: Vec, b: Vec): number {
  let d = 0
  let x = 0
  let y = 0
  for (let i = 0; i < a.length; i++) {
    d += a[i] * b[i]
    x += a[i] * a[i]
    y += b[i] * b[i]
  }
  return d / (Math.sqrt(x * y) || 1)
}

/** Weighted mean of (normalised) vectors. */
export function centroid(items: { v: Vec; w: number }[]): Vec {
  const dim = items[0]?.v.length ?? 0
  const out = new Array(dim).fill(0)
  let total = 0
  for (const it of items) {
    const n = norm(it.v)
    for (let i = 0; i < dim; i++) out[i] += n[i] * it.w
    total += it.w
  }
  return out.map((x) => x / (total || 1))
}

export interface Item {
  v: Vec // voice fingerprint for one transcript line
  w: number // how much speech it is made from (frames); longer = more reliable
}

// How alike two voices must be (cosine of fingerprints). Measured on LibriSpeech readers with the
// vosk-model-spk-0.4 model: single lines of the same person 0.4-0.9, of different people up to 0.66; averaged
// over several lines (groups), the same person stays above about 0.7 and two different people below about 0.65.
export const SAME_SPEAKER = 0.66 // merge two groups of lines into one speaker
export const MATCH_PERSON = 0.72 // say a speaker is a saved person
export const MIN_RELIABLE = 150 // frames (about 1.5 s of speech) before a line can start its own speaker

/**
 * Groups lines into speakers. Returns a speaker number (0, 1, 2…, biggest first) per line, or -1 when a
 * line is too short to tell. Long lines are grouped first; short ones then join the closest speaker
 * when they are close enough.
 */
export function cluster(items: (Item | null)[], threshold = SAME_SPEAKER): { labels: number[]; centroids: Vec[]; weights: number[] } {
  type G = { members: number[]; c: Vec; w: number }
  let groups: G[] = []
  const long = items.map((it, i) => (it && it.w >= MIN_RELIABLE ? i : -1)).filter((i) => i >= 0)
  // 1. A fast first pass: lines join a group they are clearly alike, so a long call has few groups.
  for (const i of long) {
    const it = items[i]!
    let best = -1
    let bestSim = 0.72
    groups.forEach((g, k) => {
      const s = cosine(g.c, it.v)
      if (s > bestSim) {
        bestSim = s
        best = k
      }
    })
    if (best >= 0) {
      const g = groups[best]
      g.members.push(i)
      g.c = centroid(g.members.map((m) => items[m]!))
      g.w += it.w
    } else groups.push({ members: [i], c: norm(it.v), w: it.w })
  }
  // 2. Merge the closest pair of groups while they sound like the same person.
  for (;;) {
    let bi = -1
    let bj = -1
    let bs = threshold
    for (let i = 0; i < groups.length; i++)
      for (let j = i + 1; j < groups.length; j++) {
        const s = cosine(groups[i].c, groups[j].c)
        if (s >= bs) {
          bs = s
          bi = i
          bj = j
        }
      }
    if (bi < 0) break
    const a = groups[bi]
    const b = groups[bj]
    const members = [...a.members, ...b.members]
    groups[bi] = { members, c: centroid(members.map((m) => items[m]!)), w: a.w + b.w }
    groups.splice(bj, 1)
  }
  // Tiny groups (under ~3 s of speech) are usually noise or a misheard line: fold them into the closest big group.
  const big = groups.filter((g) => g.w >= 300)
  if (big.length) {
    for (const g of groups.filter((x) => x.w < 300)) {
      const k = big.reduce((bk, h, idx) => (cosine(h.c, g.c) > cosine(big[bk].c, g.c) ? idx : bk), 0)
      if (cosine(big[k].c, g.c) >= threshold - 0.15) {
        big[k].members.push(...g.members)
        big[k].w += g.w
        big[k].c = centroid(big[k].members.map((m) => items[m]!))
      } else big.push(g)
    }
    groups = big
  }
  groups.sort((a, b) => b.w - a.w)
  const labels = items.map(() => -1)
  groups.forEach((g, k) => g.members.forEach((m) => (labels[m] = k)))
  // 3. Short lines join the closest speaker if they are close enough.
  items.forEach((it, i) => {
    if (!it || labels[i] >= 0 || !groups.length) return
    let best = -1
    let bs = threshold - 0.1
    groups.forEach((g, k) => {
      const s = cosine(g.c, it.v)
      if (s > bs) {
        bs = s
        best = k
      }
    })
    labels[i] = best
  })
  return { labels, centroids: groups.map((g) => g.c), weights: groups.map((g) => g.w) }
}

export interface Voiceprint {
  personId: string
  v: Vec
}

/** The saved person a speaker sounds like, if any is close enough (each person used once). */
export function matchSpeakers(centroids: Vec[], prints: Voiceprint[], threshold = MATCH_PERSON): ({ personId: string; score: number } | null)[] {
  const people = [...new Set(prints.map((p) => p.personId))].map((id) => ({ id, c: centroid(prints.filter((p) => p.personId === id).map((p) => ({ v: p.v, w: 1 }))) }))
  const pairs: { s: number; k: number; id: string }[] = []
  centroids.forEach((c, k) => people.forEach((p) => pairs.push({ s: cosine(c, p.c), k, id: p.id })))
  pairs.sort((a, b) => b.s - a.s)
  const out: ({ personId: string; score: number } | null)[] = centroids.map(() => null)
  const used = new Set<string>()
  for (const p of pairs) {
    if (p.s < threshold) break
    if (out[p.k] || used.has(p.id)) continue
    out[p.k] = { personId: p.id, score: Math.round(p.s * 100) / 100 }
    used.add(p.id)
  }
  return out
}

// ---------- What a recap keeps ----------

export interface SpeakerEntry {
  n: number // 0-based; shown as Speaker n+1
  name?: string // the person's name when named (kept so exports work without People)
  personId?: string
  you?: boolean // the person who recorded (for one-channel recordings)
  auto?: boolean // named by voice match, not by you
  score?: number
  c: number[] // the speaker's voice fingerprint (average)
  w: number // amount of speech
}
export interface Speakers {
  list: SpeakerEntry[]
  labels: number[] // per transcript line: speaker n, or -1
  scope: 'them' | 'all' // which lines were grouped
  segCount: number
  at: number
}

