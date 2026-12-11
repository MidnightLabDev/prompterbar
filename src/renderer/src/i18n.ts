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

export function t(en: string): string {
  if (lang === 'en') return en
  const key = en.trim()
  const tr = AR[key]
  return tr ? en.replace(key, tr) : en
}
