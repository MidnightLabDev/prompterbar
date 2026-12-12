import { locale, t } from './i18n'
import type { Recap, RecapExport } from './env'
import { clock } from './recorder'

// Turning a recap into text: for the AI summary, Markdown (pastes into Notion), plain text and PDF.

export const isArabic = (t: string) => /[\u0600-\u06FF]/.test(t)

/** Who said line i: a named person, "Speaker 2", or You / Them. `ai` keeps the English words for the AI prompt. */
export function who(r: Recap, i: number, ai = false): string {
  const s = r.segments?.[i]
  if (!s) return ''
  const ar = r.language === 'ar' && !ai
  const sp = r.speakers && r.speakers.segCount === r.segments!.length ? r.speakers : null
  const n = sp ? sp.labels[i] : -1
  const e = n >= 0 ? sp!.list.find((x) => x.n === n) : undefined
  if (e) {
    if (e.you) return ar ? 'أنت' : ai ? 'You' : t('You')
    if (e.name) return e.name
    // Number speakers only when there is more than one voice to tell apart (or the file has one channel).
    if (sp!.list.length > 1 || sp!.scope === 'all') return ar ? `المتحدث ${n + 1}` : ai ? `Speaker ${n + 1}` : t('Speaker {n}', { n: n + 1 })
  }
  if (!s.speaker) return ''
  if (ar) return s.speaker === 'you' ? 'أنت' : 'هم'
  if (ai) return s.speaker === 'you' ? 'You' : 'Them'
  return s.speaker === 'you' ? t('You') : t('Them')
}

export function dateLine(r: Recap): string {
  const d = new Date(r.created)
  const date = d.toLocaleDateString(locale(), { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
  const time = d.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })
  return `${date}, ${time} · ${clock(r.duration)}`
}

/** One line per segment, for the AI. Speaker labels stay in English so the prompt can refer to them. */
export function transcriptForAi(r: Recap): string {
  return (r.segments ?? []).map((s, i) => {
    const w = who(r, i, true)
    return `[${clock(s.start)}] ${w ? w + ': ' : ''}${s.text}`
  }).join('\n')
}

function lines(r: Recap, md: boolean): string[] {
  return (r.segments ?? []).map((s, i) => {
    const label = who(r, i)
    const head = `[${clock(s.start)}]${label ? ' ' + label + ':' : ''}`
    return md ? `**${head}** ${s.text}` : `${head} ${s.text}`
  })
}

export function toMarkdown(r: Recap): string {
  const out = [`# ${r.title}`, '', `_${dateLine(r)}_`, '']
  if (r.summary?.trim()) out.push(r.summary.trim(), '')
  if (r.notes?.trim()) out.push(`## ${t('Notes')}`, '', r.notes.trim(), '')
  if (r.segments?.length) out.push(`## ${t('Transcript')}`, '', lines(r, true).join('\n\n'), '')
  return out.join('\n')
}

export function toText(r: Recap): string {
  const plain = (x: string) => x.replace(/^#+\s*/gm, '').replace(/\*\*/g, '').replace(/^- \[ \] /gm, '☐ ').replace(/^- /gm, '• ')
  const out = [r.title, dateLine(r), '']
  if (r.summary?.trim()) out.push(plain(r.summary.trim()), '')
  if (r.notes?.trim()) out.push(t('Notes').toUpperCase(), r.notes.trim(), '')
  if (r.segments?.length) out.push(t('Transcript').toUpperCase(), lines(r, false).join('\n'), '')
  return out.join('\n')
}

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const inline = (t: string) => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')

// A tiny Markdown reader for the summary: headings, bullets, checkboxes and paragraphs.
export function mdToHtml(md: string): string {
  const html: string[] = []
  let inList = false
  for (const raw of md.split('\n')) {
    const line = raw.trimEnd()
    const li = line.match(/^\s*[-*•]\s+(\[[ xX]\]\s+)?(.*)$/)
    if (li) {
      if (!inList) html.push('<ul>')
      inList = true
      html.push(`<li dir="auto">${li[1] ? (/x/i.test(li[1]) ? '☑ ' : '☐ ') : ''}${inline(li[2])}</li>`)
      continue
    }
    if (inList) html.push('</ul>')
    inList = false
    const h = line.match(/^(#{1,4})\s+(.*)$/)
    if (h) html.push(`<h${Math.min(4, h[1].length + 1)} dir="auto">${inline(h[2])}</h${Math.min(4, h[1].length + 1)}>`)
    else if (line.trim()) html.push(`<p dir="auto">${inline(line)}</p>`)
  }
  if (inList) html.push('</ul>')
  return html.join('\n')
}

export function toHtml(r: Recap): string {
  const rtl = isArabic(r.title + (r.summary ?? '') + (r.segments?.[0]?.text ?? ''))
  const segs = (r.segments ?? [])
    .map((s, i) => {
      const label = who(r, i)
      return `<div class="seg" dir="${isArabic(s.text) ? 'rtl' : 'ltr'}"><span class="t">${clock(s.start)}</span>${label ? `<b>${esc(label)}</b> ` : ''}${esc(s.text)}</div>`
    })
    .join('\n')
  return `<!doctype html><html lang="${r.language || 'en'}" dir="${rtl ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><title>${esc(r.title)}</title>
<style>
body { font-family: 'Segoe UI', 'Noto Sans Arabic', 'Geeza Pro', Arial, sans-serif; color: #18181b; font-size: 11pt; line-height: 1.5; }
h1 { font-size: 20pt; margin: 0 0 4px; } h2 { font-size: 14pt; margin: 18px 0 6px; } h3 { font-size: 12pt; margin: 14px 0 4px; }
.meta { color: #71717a; margin-bottom: 14px; } ul { padding-inline-start: 20px; } .notes { white-space: pre-wrap; }
.seg { margin: 4px 0; page-break-inside: avoid; } .t { color: #a1a1aa; font-variant-numeric: tabular-nums; margin-inline-end: 8px; }
</style></head><body>
<h1 dir="auto">${esc(r.title)}</h1><div class="meta">${esc(dateLine(r))}</div>
${r.summary?.trim() ? mdToHtml(r.summary) : ''}
${r.notes?.trim() ? `<h2>${esc(t('Notes'))}</h2><div class="notes" dir="auto">${esc(r.notes)}</div>` : ''}
${segs ? `<h2>${esc(t('Transcript'))}</h2>${segs}` : ''}
</body></html>`
}

/** What is sent to Notion or Linear (only when you press Send). */
export function toExport(r: Recap, people: string[]): RecapExport {
  return { title: r.title, created: r.created, when: dateLine(r), people, summary: r.summary ?? '', notes: r.notes ?? '', lines: lines(r, false) }
}
