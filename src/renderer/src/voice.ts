import { micConstraints } from './mic'
import { t } from './i18n'
import { languageOfScript, scriptCounts, VOICE_PACKS } from '../../shared/languages'

// Microphone capture. The audio goes to the offline speech engine in the main process.

export interface VoiceHandle {
  stop: () => void
}

// Common little words that give away a Latin-script language.
const STOPWORDS: Record<string, string[]> = {
  en: ['the', 'and', 'is', 'you', 'that', 'of', 'to', 'it', 'we', 'this', 'with', 'for'],
  fr: ['le', 'la', 'les', 'et', 'est', 'vous', 'nous', 'une', 'des', 'pour', 'que', 'dans'],
  es: ['el', 'los', 'las', 'y', 'es', 'que', 'una', 'para', 'por', 'con', 'del', 'como'],
  de: ['der', 'die', 'das', 'und', 'ist', 'nicht', 'ich', 'wir', 'sie', 'mit', 'ein', 'auf'],
  pt: ['o', 'os', 'e', 'é', 'não', 'uma', 'para', 'com', 'você', 'do', 'da', 'que'],
  it: ['il', 'lo', 'gli', 'e', 'è', 'che', 'non', 'una', 'per', 'con', 'sono', 'della'],
  nl: ['de', 'het', 'en', 'is', 'een', 'niet', 'ik', 'wij', 'je', 'van', 'met', 'dat'],
  tr: ['ve', 'bir', 'bu', 'için', 'ile', 'çok', 'ben', 'biz', 'da', 'de', 'ne', 'olarak'],
  pl: ['i', 'w', 'nie', 'się', 'na', 'jest', 'że', 'to', 'z', 'do', 'jak', 'oraz'],
  ca: ['és', 'amb', 'els', 'dels', 'als', 'molt', 'aquest', 'però', 'també', 'perquè', 'nosaltres', 'vosaltres'],
  uz: ['va', 'bilan', 'uchun', 'emas', 'men', 'biz', 'ham', 'bir', 'edi', 'qilib', 'haqida', 'lekin']
}

const VIETNAMESE = /[ăđơưạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ]/i

export function guessLatin(script: string): string {
  const words = script.toLowerCase().split(/[^\p{L}]+/u).filter(Boolean)
  let best = 'en'
  let bestScore = 0
  for (const [lang, list] of Object.entries(STOPWORDS)) {
    const set = new Set(list)
    const score = words.reduce((n, w) => n + (set.has(w) ? 1 : 0), 0)
    if (score > bestScore) [best, bestScore] = [lang, score]
  }
  return best
}

// Which voice packs a script needs, from the alphabets it uses.
export function languagesFor(script: string, choice: string): string[] {
  if (choice !== 'auto') return [choice]
  const langs: string[] = []
  if (/[\u0600-\u06FF]/.test(script)) langs.push(/[پچژگ]/.test(script) ? 'fa' : 'ar')
  if (/[A-Za-z]/.test(script)) langs.push(VIETNAMESE.test(script) ? 'vi' : guessLatin(script))
  if (/[\u0400-\u04FF]/.test(script)) langs.push(/[іїєґ]/i.test(script) ? 'uk' : 'ru')
  if (/[\u0900-\u097F]/.test(script)) langs.push('hi')
  if (/[\u0A80-\u0AFF]/.test(script)) langs.push('gu')
  if (/[\u0C00-\u0C7F]/.test(script)) langs.push('te')
  if (/[\u3040-\u30FF]/.test(script)) langs.push('ja')
  else if (/[\u4E00-\u9FFF]/.test(script)) langs.push('zh')
  if (/[\uAC00-\uD7AF]/.test(script)) langs.push('ko')
  return langs.length ? langs.slice(0, 3) : ['en']
}

/**
 * When Voice is set to Auto and most of the script is in a language voice-follow has no pack for
 * (for example Urdu), returns that language's code so the app can use Talk mode instead. '' otherwise.
 */
export function voiceGap(script: string): string {
  const counts = scriptCounts(script)
  if (!counts.length) return ''
  let top = counts[0].script
  if (top === 'han' && counts.some((c) => c.script === 'ja')) top = 'ja'
  if (top === 'latin') return '' // Latin letters are always read by one of the packs
  const lang = languageOfScript(top, script)
  return VOICE_PACKS.includes(lang) ? '' : lang
}

export async function startListening(
  langs: string[],
  micId: string,
  onWords: (words: string[]) => void,
  onStatus: (status: string) => void
): Promise<VoiceHandle> {
  onStatus(t('Getting the voice pack ready…'))
  const rate = await window.bar.speechStart(langs)

  // Each language keeps its own stream of heard words.
  const finalWords: Record<string, string[]> = {}
  window.bar.onSpeechText((msg) => {
    const heard = msg.text.split(/\s+/).filter(Boolean)
    const done = finalWords[msg.lang] ?? []
    if (msg.type === 'final') {
      finalWords[msg.lang] = [...done, ...heard].slice(-10)
      onWords(finalWords[msg.lang])
    } else {
      onWords([...done, ...heard].slice(-10))
    }
  })

  const stream = await navigator.mediaDevices.getUserMedia({
    video: false,
    audio: micConstraints(micId)
  })
  // Chromium resamples the mic to the rate the speech engine wants.
  const ctx = new AudioContext({ sampleRate: rate })
  const source = ctx.createMediaStreamSource(stream)
  const node = ctx.createScriptProcessor(4096, 1, 1)
  node.onaudioprocess = (e) => {
    const f32 = e.inputBuffer.getChannelData(0)
    const i16 = new Int16Array(f32.length)
    for (let i = 0; i < f32.length; i++) {
      const v = Math.max(-1, Math.min(1, f32[i]))
      i16[i] = v < 0 ? v * 0x8000 : v * 0x7fff
    }
    window.bar.speechAudio(i16.buffer)
  }
  source.connect(node)
  node.connect(ctx.destination)
  onStatus('Listening')

  return {
    stop: () => {
      node.disconnect()
      source.disconnect()
      stream.getTracks().forEach((t) => t.stop())
      ctx.close()
      window.bar.speechStop()
    }
  }
}
