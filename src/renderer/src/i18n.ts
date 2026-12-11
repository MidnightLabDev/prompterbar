import { AR } from './i18n-ar'

// App language. Text not yet translated stays in English.
export type UiLang = 'auto' | 'en' | 'ar'
let lang: 'en' | 'ar' = 'en'

export function resolveUiLang(choice: UiLang): 'en' | 'ar' {
  if (choice === 'en' || choice === 'ar') return choice
  return typeof navigator !== 'undefined' && /^ar\b/i.test(navigator.language) ? 'ar' : 'en'
}

export function setUiLang(choice: UiLang): void {
  lang = resolveUiLang(choice)
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lang
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'
  }
}

// On a Mac the shortcuts use ⌘ Cmd and ⌥ Option where Windows and Linux use Ctrl and Alt.
const isMac = typeof window !== 'undefined' && (window as any).bar?.platform === 'darwin'
const macKeys = (s: string): string => (isMac ? s.replace(/Ctrl\+Alt\+/g, 'Cmd+Option+') : s)

export function t(en: string): string {
  if (lang === 'en') return macKeys(en)
  const key = en.trim()
  const tr = AR[key]
  return macKeys(tr ? en.replace(key, tr) : en)
}
