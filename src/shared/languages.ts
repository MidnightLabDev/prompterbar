// Languages for AI scripts, recaps and voice-follow. No Electron or browser imports, so the
// main process, the window and the tests can all use it.

export interface Variant {
  id: string // stored in settings
  label: string // short English label for the menu (translated in the window)
  prompt: string // how the AI is told
}

export interface ScriptLang {
  id: string // matches the voice pack id where there is one
  english: string
  native: string
  rtl?: boolean
  cjk?: 'zh' | 'ja' | 'ko'
  variants?: Variant[] // the first one is the default
}

/** Every language voice-follow can read, for Write, Translate and Rewrite. */
export const SCRIPT_LANGS: ScriptLang[] = [
  {
    id: 'en',
    english: 'English',
    native: 'English',
    variants: [
      { id: 'us', label: 'American', prompt: 'American English' },
      { id: 'uk', label: 'British', prompt: 'British English' },
      { id: 'in', label: 'Indian', prompt: 'Indian English' }
    ]
  },
  {
    id: 'ar',
    english: 'Arabic',
    native: 'العربية',
    rtl: true,
    variants: [
      { id: 'msa', label: 'Modern Standard', prompt: 'Modern Standard Arabic (fusha)' },
      { id: 'gulf', label: 'Gulf', prompt: 'Gulf Arabic (Khaleeji, as spoken in the UAE, Saudi Arabia, Kuwait, Qatar, Bahrain and Oman)' },
      { id: 'levantine', label: 'Levantine', prompt: 'Levantine Arabic (as spoken in Syria, Lebanon, Jordan and Palestine)' },
      { id: 'egyptian', label: 'Egyptian', prompt: 'Egyptian Arabic' },
      { id: 'iraqi', label: 'Iraqi', prompt: 'Iraqi Arabic' },
      { id: 'maghrebi', label: 'Maghrebi', prompt: 'Maghrebi Arabic (Darija, as spoken in Morocco, Algeria and Tunisia)' }
    ]
  },
  {
    id: 'es',
    english: 'Spanish',
    native: 'Español',
    variants: [
      { id: 'es', label: 'Spain', prompt: 'Spanish as spoken in Spain' },
      { id: 'latam', label: 'Latin America', prompt: 'Latin American Spanish' }
    ]
  },
  {
    id: 'fr',
    english: 'French',
    native: 'Français',
    variants: [
      { id: 'fr', label: 'France', prompt: 'French as spoken in France' },
      { id: 'ca', label: 'Canada', prompt: 'Canadian French (as spoken in Québec)' }
    ]
  },
  {
    id: 'pt',
    english: 'Portuguese',
    native: 'Português',
    variants: [
      { id: 'br', label: 'Brazil', prompt: 'Brazilian Portuguese' },
      { id: 'pt', label: 'Portugal', prompt: 'European Portuguese (as spoken in Portugal)' }
    ]
  },
  {
    id: 'zh',
    english: 'Chinese',
    native: '中文',
    cjk: 'zh',
    variants: [
      { id: 'hans', label: 'Simplified', prompt: 'Mandarin Chinese in Simplified Chinese characters' },
      { id: 'hant', label: 'Traditional', prompt: 'Chinese in Traditional Chinese characters' }
    ]
  },
  { id: 'de', english: 'German', native: 'Deutsch' },
  { id: 'tr', english: 'Turkish', native: 'Türkçe' },
  { id: 'it', english: 'Italian', native: 'Italiano' },
  { id: 'nl', english: 'Dutch', native: 'Nederlands' },
  { id: 'pl', english: 'Polish', native: 'Polski' },
  { id: 'ca', english: 'Catalan', native: 'Català' },
  { id: 'ru', english: 'Russian', native: 'Русский' },
  { id: 'uk', english: 'Ukrainian', native: 'Українська' },
  { id: 'uz', english: 'Uzbek', native: 'Oʻzbek' },
  { id: 'fa', english: 'Persian', native: 'فارسی', rtl: true },
  { id: 'hi', english: 'Hindi', native: 'हिन्दी' },
  { id: 'gu', english: 'Gujarati', native: 'ગુજરાતી' },
  { id: 'te', english: 'Telugu', native: 'తెలుగు' },
  { id: 'ja', english: 'Japanese', native: '日本語', cjk: 'ja' },
  { id: 'ko', english: 'Korean', native: '한국어', cjk: 'ko' },
  { id: 'vi', english: 'Vietnamese', native: 'Tiếng Việt' }
]

/** Voice packs voice-follow can download (the ids in src/main/models.ts). */
export const VOICE_PACKS = ['en', 'en-in', 'ar', 'fr', 'es', 'de', 'tr', 'pt', 'it', 'nl', 'pl', 'ca', 'ru', 'uk', 'uz', 'fa', 'hi', 'gu', 'te', 'zh', 'ja', 'ko', 'vi']

/** A language choice as the window sends it. `lang` is an id above, 'same', or 'other' with `other` typed in. */
export interface LangChoice {
  lang: string
  variant?: string
  other?: string
}

export const findLang = (id: string): ScriptLang | undefined => SCRIPT_LANGS.find((l) => l.id === id)

/** Cleans a language someone typed: one short line, no quotes or instructions. */
export function cleanOther(s: string | undefined): string {
  return (s ?? '')
    .replace(/[\r\n"“”`<>{}]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60)
}

/** How the AI is told the language, e.g. "Gulf Arabic (Khaleeji, …)". '' means "same as the input". */
export function langForPrompt(c: LangChoice | undefined): string {
  if (!c || !c.lang || c.lang === 'same') return ''
  if (c.lang === 'other') return cleanOther(c.other)
  const l = findLang(c.lang)
  if (!l) return ''
  if (!l.variants) return l.english
  const v = l.variants.find((x) => x.id === c.variant) ?? l.variants[0]
  return v.prompt
}

/** Writing notes for scripts that need them: right-to-left and Chinese, Japanese, Korean. */
export function writingNotes(c: LangChoice | undefined): string {
  const l = c ? findLang(c.lang) : undefined
  const notes: string[] = []
  if (c?.lang === 'other') notes.push('Use the standard writing system and spelling for that language.')
  if (l?.rtl) notes.push(`Write in the ${l.english} script, right to left. Section lines still start with "# " at the very start of the line, before the title. Keep brand names that are in Latin letters as they are.`)
  if (l?.cjk === 'zh' || l?.cjk === 'ja') notes.push(`Use ${l.cjk === 'zh' ? 'Chinese' : 'Japanese'} punctuation (full-width, like ，。？！) and do not put spaces between words. Section lines still start with "# " followed by the title.`)
  if (l?.cjk === 'ko') notes.push('Use normal Korean spacing between words and Korean punctuation.')
  if (l?.id === 'zh') {
    const v = l.variants!.find((x) => x.id === c?.variant) ?? l.variants![0]
    notes.push(v.id === 'hant' ? 'Use Traditional Chinese characters only.' : 'Use Simplified Chinese characters only.')
  }
  if (l?.id === 'ar' && c?.variant && c.variant !== 'msa') notes.push('Write it the way people really speak in that dialect, in Arabic letters, not in Modern Standard Arabic.')
  return notes.join(' ')
}

/** Rough spoken length: words for most languages, characters for Chinese and Japanese. */
export function lengthLine(minutes: number, c: LangChoice | undefined): string {
  const l = c ? findLang(c.lang) : undefined
  if (l?.cjk === 'zh') return `about ${minutes} minute(s) spoken, roughly ${Math.round(minutes * 250)} Chinese characters`
  if (l?.cjk === 'ja') return `about ${minutes} minute(s) spoken, roughly ${Math.round(minutes * 300)} Japanese characters`
  return `about ${minutes} minute(s) spoken, roughly ${Math.round(minutes * 140)} words`
}

/** The line that tells the AI which language to write in. */
export function langLine(c: LangChoice | undefined): string {
  const name = langForPrompt(c)
  const notes = writingNotes(c)
  return (name ? `Write the script in ${name}.` : 'Write the script in the same language as the input.') + (notes ? ' ' + notes : '')
}

// ---------- Every language Whisper can transcribe (whisper.cpp's list) ----------
export const WHISPER_LANGS: Record<string, string> = {
  en: 'English', zh: 'Chinese', de: 'German', es: 'Spanish', ru: 'Russian', ko: 'Korean', fr: 'French', ja: 'Japanese',
  pt: 'Portuguese', tr: 'Turkish', pl: 'Polish', ca: 'Catalan', nl: 'Dutch', ar: 'Arabic', sv: 'Swedish', it: 'Italian',
  id: 'Indonesian', hi: 'Hindi', fi: 'Finnish', vi: 'Vietnamese', he: 'Hebrew', uk: 'Ukrainian', el: 'Greek', ms: 'Malay',
  cs: 'Czech', ro: 'Romanian', da: 'Danish', hu: 'Hungarian', ta: 'Tamil', no: 'Norwegian', th: 'Thai', ur: 'Urdu',
  hr: 'Croatian', bg: 'Bulgarian', lt: 'Lithuanian', la: 'Latin', mi: 'Maori', ml: 'Malayalam', cy: 'Welsh', sk: 'Slovak',
  te: 'Telugu', fa: 'Persian', lv: 'Latvian', bn: 'Bengali', sr: 'Serbian', az: 'Azerbaijani', sl: 'Slovenian', kn: 'Kannada',
  et: 'Estonian', mk: 'Macedonian', br: 'Breton', eu: 'Basque', is: 'Icelandic', hy: 'Armenian', ne: 'Nepali', mn: 'Mongolian',
  bs: 'Bosnian', kk: 'Kazakh', sq: 'Albanian', sw: 'Swahili', gl: 'Galician', mr: 'Marathi', pa: 'Punjabi', si: 'Sinhala',
  km: 'Khmer', sn: 'Shona', yo: 'Yoruba', so: 'Somali', af: 'Afrikaans', oc: 'Occitan', ka: 'Georgian', be: 'Belarusian',
  tg: 'Tajik', sd: 'Sindhi', gu: 'Gujarati', am: 'Amharic', yi: 'Yiddish', lo: 'Lao', uz: 'Uzbek', fo: 'Faroese',
  ht: 'Haitian Creole', ps: 'Pashto', tk: 'Turkmen', nn: 'Nynorsk', mt: 'Maltese', sa: 'Sanskrit', lb: 'Luxembourgish', my: 'Myanmar (Burmese)',
  bo: 'Tibetan', tl: 'Tagalog', mg: 'Malagasy', as: 'Assamese', tt: 'Tatar', haw: 'Hawaiian', ln: 'Lingala', ha: 'Hausa',
  ba: 'Bashkir', jw: 'Javanese', su: 'Sundanese', yue: 'Cantonese'
}

/** "Write the recap in …": a Whisper code, or the transcript's own language for 'auto'. */
export function recapLanguage(code?: string): string {
  if (!code || code === 'auto') return 'the same language as the transcript'
  return WHISPER_LANGS[code] ?? 'the same language as the transcript'
}

// ---------- Which language a script is in ----------
const RANGES: [RegExp, string][] = [
  [/[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/gu, 'arabic'],
  [/[\u0590-\u05FF]/gu, 'he'],
  [/[\u0400-\u04FF]/gu, 'cyrillic'],
  [/[\u0370-\u03FF]/gu, 'el'],
  [/[\u0900-\u097F]/gu, 'hi'],
  [/[\u0980-\u09FF]/gu, 'bn'],
  [/[\u0A00-\u0A7F]/gu, 'pa'],
  [/[\u0A80-\u0AFF]/gu, 'gu'],
  [/[\u0B80-\u0BFF]/gu, 'ta'],
  [/[\u0C00-\u0C7F]/gu, 'te'],
  [/[\u0C80-\u0CFF]/gu, 'kn'],
  [/[\u0D00-\u0D7F]/gu, 'ml'],
  [/[\u0D80-\u0DFF]/gu, 'si'],
  [/[\u0E00-\u0E7F]/gu, 'th'],
  [/[\u0E80-\u0EFF]/gu, 'lo'],
  [/[\u1000-\u109F]/gu, 'my'],
  [/[\u10A0-\u10FF]/gu, 'ka'],
  [/[\u0530-\u058F]/gu, 'hy'],
  [/[\u1200-\u137F]/gu, 'am'],
  [/[\u1780-\u17FF]/gu, 'km'],
  [/[\u3040-\u30FF]/gu, 'ja'],
  [/[\u4E00-\u9FFF]/gu, 'han'],
  [/[\uAC00-\uD7AF\u1100-\u11FF]/gu, 'ko'],
  [/[A-Za-z\u00C0-\u024F\u1E00-\u1EFF]/gu, 'latin']
]

/** Letters only Urdu uses among Arabic-script languages. */
export const URDU_LETTERS = /[ٹڈڑںےۓ]/
const PERSIAN_LETTERS = /[پچژگ]/

/** Letter counts by writing system, biggest first. */
export function scriptCounts(text: string): { script: string; n: number }[] {
  const out: { script: string; n: number }[] = []
  for (const [re, script] of RANGES) {
    const n = text.match(re)?.length ?? 0
    if (n) out.push({ script, n })
  }
  return out.sort((a, b) => b.n - a.n)
}

/** The language a script of this writing system is most likely in (Latin is guessed elsewhere). */
export function languageOfScript(script: string, text: string): string {
  if (script === 'arabic') {
    // Urdu has its own letters; ھ (do-chashmi he) is also very common in Urdu and rare in Arabic.
    const urdu = (text.match(/[ٹڈڑںےۓ]/g)?.length ?? 0) + (text.match(/ھ/g)?.length ?? 0)
    if (urdu >= 2 || (urdu && URDU_LETTERS.test(text))) return 'ur'
    return PERSIAN_LETTERS.test(text) ? 'fa' : 'ar'
  }
  if (script === 'cyrillic') return /[іїєґ]/i.test(text) ? 'uk' : 'ru'
  if (script === 'han') return 'zh'
  return script
}

/** Is the script mostly in Arabic (the language, not just the letters)? */
export function isMostlyArabic(text: string): boolean {
  const top = scriptCounts(text)[0]
  return !!top && top.script === 'arabic' && languageOfScript('arabic', text) === 'ar'
}
