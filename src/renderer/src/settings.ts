import type { UiLang } from './i18n'
import type { LangChoice } from '../../shared/languages'

export type ScrollMode = 'manual' | 'talk' | 'voice'
export type Theme = 'dark' | 'light' | 'contrast'

export interface Settings {
  script: string // text of the script being edited / read
  currentId: string // which saved script it is
  fontSize: number // px
  speed: number // pixels per second (Manual and Talk)
  opacity: number // 0.3 - 1
  hidden: boolean // hidden from screen share
  mirror: boolean
  scrollMode: ScrollMode // Manual: fixed speed · Talk: moves while you speak · Voice: follows your words
  voiceLang: string // 'auto' or a voice pack id (en, ar, fr, …)
  micId: string // '' = system default microphone
  talkGate: number // 0-1, how loud counts as speaking in Talk mode
  countdown: number // seconds before scrolling starts (0 = off)
  theme: Theme
  recapModel: string // '' = best for this computer
  recapLang: string // language spoken on calls, for transcription: 'auto' or a Whisper code
  recapCallAudio: boolean // also record the sound of the call (Windows)
  pinnedPerson: string // person whose open items show on the prompter ('' = none)
  showPinned: boolean // show them while prompting
  callDetect: boolean // nudge to record when a call app starts using the microphone (Windows)
  callMuted: string[] // call apps not to ask about
  speakerNames: boolean // after transcribing, tell voices apart and name people you've named before
  showReadingLine: boolean // the yellow line across the middle while prompting
  flip: boolean // upside down, for rigs that hang the screen
  studioDisplay: number // 0 = the normal bar; otherwise the screen to fill while prompting
  studioFontSize: number // px, text size when filling a screen
  useClicker: boolean // Page Up / Page Down from clickers and foot pedals while prompting; off by default so slides keep those keys
  uiLang: UiLang // app menus language
  aiWrite: LangChoice // last language picked for Write and Rewrite ('same' = as the input)
  aiTranslate: LangChoice // last language picked to translate into
  summaryLang: string // recaps, briefs and talking points: 'auto' (the call's language) or a Whisper code
}

const KEY = 'prompterbar.settings.v3'

export const defaults: Settings = {
  script:
    '# Welcome\nPaste your script here.\n\nPrompterBar sits right under your webcam, so you can read while looking at the camera.\n\nIt stays hidden when you share your screen.\n\n# بالعربية\nيدعم العربية أيضاً — اكتب نصك هنا.',
  currentId: '',
  fontSize: 28,
  speed: 40,
  opacity: 0.85,
  hidden: true,
  mirror: false,
  scrollMode: 'manual',
  voiceLang: 'auto',
  micId: '',
  talkGate: 0.25,
  countdown: 3,
  theme: 'dark',
  recapModel: '',
  recapLang: 'auto',
  recapCallAudio: true,
  pinnedPerson: '',
  showPinned: true,
  callDetect: true,
  callMuted: [],
  speakerNames: true,
  showReadingLine: true,
  flip: false,
  studioDisplay: 0,
  studioFontSize: 64,
  useClicker: false,
  uiLang: 'auto',
  aiWrite: { lang: 'same' },
  aiTranslate: { lang: 'en' },
  summaryLang: 'auto'
}

export function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return { ...defaults, ...JSON.parse(raw) }
    // Carry over settings from earlier versions.
    const old = localStorage.getItem('prompterbar.settings.v2') ?? localStorage.getItem('prompterbar.settings.v1')
    if (!old) return defaults
    const o = JSON.parse(old)
    const { followVoice, ...rest } = o
    return { ...defaults, ...rest, scrollMode: followVoice ? 'voice' : 'manual', voiceLang: o.voiceLang ?? 'auto' }
  } catch {
    return defaults
  }
}

export function save(s: Settings): void {
  localStorage.setItem(KEY, JSON.stringify(s))
}

/** The language picked for recaps, briefs and talking points, or '' to use the call's own language. */
export function summaryLang(): string {
  const v = load().summaryLang
  return v && v !== 'auto' ? v : ''
}
