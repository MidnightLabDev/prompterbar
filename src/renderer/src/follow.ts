// Matches what the speaker says to a position in the script.

export interface Token {
  text: string // as written
  norm: string // normalised for matching ('' for whitespace)
  word: number // index among words, -1 for whitespace
}

const ARABIC_MARKS = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g

// Chinese and Japanese are written without spaces, so each character counts as a word.
const CJK = /[\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/
const CJK_SPLIT = /([\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF])/

/** Splits a word into matchable pieces: CJK characters one by one, anything else whole. */
export function pieces(w: string): string[] {
  if (!CJK.test(w)) return [w]
  return w.split(CJK_SPLIT).filter((p) => p && /[\p{L}\p{N}]/u.test(p))
}

export function normalise(w: string): string {
  return w
    .toLowerCase()
    // Accents (é, ü, ñ, ç): match with or without them.
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .normalize('NFC')
    .replace(ARABIC_MARKS, '')
    .replace(/[إأآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N}']/gu, '')
}

export function tokenise(script: string): { tokens: Token[]; words: string[] } {
  const tokens: Token[] = []
  const words: string[] = []
  for (const part of script.split(/(\s+)/)) {
    if (!part) continue
    if (/^\s+$/.test(part)) {
      tokens.push({ text: part, norm: '', word: -1 })
      continue
    }
    if (CJK.test(part)) {
      for (const p of part.split(CJK_SPLIT)) {
        if (!p) continue
        const norm = normalise(p)
        if (!norm) {
          tokens.push({ text: p, norm: '', word: -1 })
          continue
        }
        tokens.push({ text: p, norm, word: words.length })
        words.push(norm)
      }
      continue
    }
    const norm = normalise(part)
    tokens.push({ text: part, norm, word: words.length })
    words.push(norm)
  }
  return { tokens, words }
}

function similar(a: string, b: string): boolean {
  if (!a || !b) return false
  if (a === b) return true
  if (Math.min(a.length, b.length) <= 2) return false
  // Levenshtein ratio
  const m = a.length
  const n = b.length
  const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)])
  for (let j = 1; j <= n; j++) d[0][j] = j
  for (let i = 1; i <= m; i++)
    for (let j = 1; j <= n; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
  return 1 - d[m][n] / Math.max(m, n) >= 0.7
}

/**
 * Given the script words, the current position (next word to say) and the last
 * few heard words, returns the new position, or the same one when unsure.
 */
export function advance(words: string[], pos: number, heard: string[]): number {
  const recent = heard.flatMap(pieces).map(normalise).filter(Boolean).slice(-5)
  if (recent.length === 0) return pos

  const from = Math.max(0, pos - 8)
  const to = Math.min(words.length, pos + 40)
  let best = { score: 0, end: pos }

  for (let start = from; start < to; start++) {
    // Align recent words in order against script words starting here.
    let i = start
    let score = 0
    let end = start
    for (const w of recent) {
      for (let k = i; k < Math.min(words.length, i + 3); k++) {
        if (similar(w, words[k])) {
          score++
          end = k + 1
          i = k + 1
          break
        }
      }
    }
    // Prefer more matches, then staying close to where we are.
    const distancePenalty = Math.abs(start - pos) * 0.01
    const total = score - distancePenalty
    if (score >= Math.min(2, recent.length) && total > best.score) best = { score: total, end }
  }

  // Never jump far backwards on a weak match.
  if (best.end < pos - 3 && best.score < 3) return pos
  return best.end
}
