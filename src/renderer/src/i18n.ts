import { createElement, Fragment, type ReactNode } from 'react'
import ar from './locales/ar.json'
import es from './locales/es.json'
import fr from './locales/fr.json'
import tr from './locales/tr.json'
import ur from './locales/ur.json'
import hi from './locales/hi.json'
import pt from './locales/pt.json'
import zh from './locales/zh.json'

// App language. Each locales/<code>.json maps the English text, exactly as written in the code,
// to the translation. Text that is missing from a file stays in English.
// How to fix or add a language: see CONTRIBUTING.md.

export const UI_LANGS = [
  { id: 'en', native: 'English', english: 'English' },
  { id: 'ar', native: 'العربية', english: 'Arabic' },
  { id: 'es', native: 'Español', english: 'Spanish' },
  { id: 'fr', native: 'Français', english: 'French' },
  { id: 'tr', native: 'Türkçe', english: 'Turkish' },
  { id: 'ur', native: 'اردو', english: 'Urdu' },
  { id: 'hi', native: 'हिन्दी', english: 'Hindi' },
  { id: 'pt', native: 'Português (Brasil)', english: 'Portuguese' },
  { id: 'zh', native: '简体中文', english: 'Chinese (Simplified)' }
] as const

export type Lang = (typeof UI_LANGS)[number]['id']
export type UiLang = 'auto' | Lang

const DICTS: Record<string, Record<string, string>> = { ar, es, fr, tr, ur, hi, pt, zh }
const RTL = new Set(['ar', 'ur'])
// Dates and times in the app's language (Latin digits, like the rest of the app).
const LOCALE: Record<Lang, string> = { en: 'en-GB', ar: 'ar-u-nu-latn', es: 'es', fr: 'fr', tr: 'tr', ur: 'ur-u-nu-latn', hi: 'hi-IN-u-nu-latn', pt: 'pt-BR', zh: 'zh-CN' }

let lang: Lang = 'en'

/** Picks the app language: the setting, or the system language when it is 'auto'. */
export function resolveUiLang(choice: UiLang | string, system = typeof navigator !== 'undefined' ? navigator.language : 'en'): Lang {
  if (UI_LANGS.some((l) => l.id === choice)) return choice as Lang
  const base = (system || 'en').toLowerCase().split(/[-_]/)[0]
  return (UI_LANGS.find((l) => l.id === base)?.id ?? 'en') as Lang
}

export function setUiLang(choice: UiLang | string): void {
  lang = resolveUiLang(choice)
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lang
    document.documentElement.dir = RTL.has(lang) ? 'rtl' : 'ltr'
  }
}

export const uiLang = (): Lang => lang
export const isRtl = (): boolean => RTL.has(lang)
export const locale = (): string => LOCALE[lang]

// On a Mac the shortcuts use ⌘ Cmd and ⌥ Option where Windows and Linux use Ctrl and Alt.
const isMac = typeof window !== 'undefined' && (window as any).bar?.platform === 'darwin'
const macKeys = (s: string): string => (isMac ? s.replace(/Ctrl\+Alt\+/g, 'Cmd+Option+') : s)

/** Translates a piece of English text. {name} in the text is filled from vars. */
export function t(en: string, vars?: Record<string, string | number>): string {
  let out = en
  if (lang !== 'en') {
    const key = en.trim()
    const hit = DICTS[lang]?.[key]
    if (hit) out = en.replace(key, hit)
  }
  if (vars) out = out.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m))
  return macKeys(out)
}

/** Like t(), for text with <b>bold</b> parts, so whole sentences translate together. */
export function tb(en: string, vars?: Record<string, string | number>): ReactNode {
  const parts = t(en, vars).split(/<b>(.*?)<\/b>/g)
  return createElement(Fragment, null, ...parts.map((p, i) => (i % 2 ? createElement('b', { key: i }, p) : p)))
}

/** A language's name in the app's language, e.g. "Urdu" or "الأردية". */
export function langName(code: string, fallback?: string): string {
  try {
    const name = new Intl.DisplayNames([locale()], { type: 'language' }).of(code === 'jw' ? 'jv' : code)
    if (name && name !== code) return name
  } catch {
    /* older engines */
  }
  return fallback ?? code
}

/** A language's name in itself, e.g. "اردو". */
export function nativeName(code: string, fallback?: string): string {
  try {
    const c = code === 'jw' ? 'jv' : code
    const name = new Intl.DisplayNames([c], { type: 'language' }).of(c)
    if (name && name !== c) return name
  } catch {
    /* older engines */
  }
  return fallback ?? code
}
