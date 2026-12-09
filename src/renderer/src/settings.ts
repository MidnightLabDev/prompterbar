export interface Settings {
  script: string
  fontSize: number // px
  speed: number // pixels per second
  opacity: number // 0.3 - 1
  hidden: boolean // hidden from screen share
  mirror: boolean
  followVoice: boolean // scroll with the speaker's voice instead of a fixed speed
  voiceLang: string
}

const KEY = 'prompterbar.settings.v1'

export const defaults: Settings = {
  script:
    'Paste your script here.\n\nPrompterBar sits right under your webcam, so you can read while looking at the camera.\n\nIt stays hidden when you share your screen.\n\nيدعم العربية أيضاً — اكتب نصك هنا.',
  fontSize: 28,
  speed: 40,
  opacity: 0.85,
  hidden: true,
  mirror: false,
  followVoice: false,
  voiceLang: 'en'
}

export function load(): Settings {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? { ...defaults, ...JSON.parse(raw) } : defaults
  } catch {
    return defaults
  }
}

export function save(s: Settings): void {
  localStorage.setItem(KEY, JSON.stringify(s))
}
