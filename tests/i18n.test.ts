// Every piece of text the app translates is in every language file, with nothing left empty.
import { suite } from './check'
import ts from 'typescript'
import { readdirSync, readFileSync, statSync } from 'fs'
import { join } from 'path'
import { resolveUiLang, setUiLang, t, UI_LANGS } from '../src/renderer/src/i18n'

const src = join(process.cwd(), 'src/renderer/src')
const locales = join(src, 'locales')
const read = (f: string) => JSON.parse(readFileSync(join(locales, f), 'utf8'))

function keysInCode(): Set<string> {
  const keys = new Set<string>()
  const walk = (dir: string) => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f)
      if (statSync(p).isDirectory()) walk(p)
      else if (/\.(ts|tsx)$/.test(f) && !f.endsWith('.d.ts')) {
        const sf = ts.createSourceFile(f, readFileSync(p, 'utf8'), ts.ScriptTarget.Latest, true, f.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
        const visit = (n: ts.Node) => {
          if (ts.isCallExpression(n) && /^(t|tb)$/.test(n.expression.getText(sf))) {
            const a = n.arguments[0]
            if (a && (ts.isStringLiteral(a) || ts.isNoSubstitutionTemplateLiteral(a)) && a.text.trim()) keys.add(a.text.trim())
          }
          ts.forEachChild(n, visit)
        }
        visit(sf)
      }
    }
  }
  walk(src)
  return keys
}

const shape = (s: string) => JSON.stringify([[...s.matchAll(/\{\w+\}/g)].map((m) => m[0]).sort(), s.split('<b>').length, s.split('</b>').length])

export default async function (): Promise<number> {
  const { check, failed } = suite()
  const en = read('en.json') as Record<string, string>
  const enKeys = Object.keys(en)
  const dynamic: string[] = read('dynamic.json').keys
  const code = keysInCode()

  const missingEn = [...code].filter((k) => !(k in en))
  check('Every t() text in the code is in en.json', !missingEn.length, missingEn.slice(0, 5))
  const stale = enKeys.filter((k) => !code.has(k) && !dynamic.includes(k))
  check('en.json has no text the code no longer uses', !stale.length, stale.slice(0, 5))

  const files = readdirSync(locales).filter((f) => /^[a-z]{2}\.json$/.test(f) && f !== 'en.json')
  check('One file for every app language', files.length === UI_LANGS.length - 1 && UI_LANGS.every((l) => l.id === 'en' || files.includes(l.id + '.json')), files)
  for (const f of files) {
    const d = read(f) as Record<string, string>
    const missing = enKeys.filter((k) => !(k in d))
    const empty = Object.entries(d).filter(([, v]) => typeof v !== 'string' || !v.trim()).map(([k]) => k)
    const extra = Object.keys(d).filter((k) => !(k in en))
    const broken = enKeys.filter((k) => k in d && shape(k) !== shape(d[k]))
    check(`${f}: has every text`, !missing.length, missing.slice(0, 5))
    check(`${f}: nothing empty`, !empty.length, empty.slice(0, 5))
    check(`${f}: no unknown text`, !extra.length, extra.slice(0, 5))
    check(`${f}: keeps {placeholders} and <b> marks`, !broken.length, broken.slice(0, 3))
  }

  check('Auto picks Urdu from ur-PK', resolveUiLang('auto', 'ur-PK') === 'ur')
  check('Auto picks Chinese from zh-CN', resolveUiLang('auto', 'zh-CN') === 'zh')
  check('Auto picks Portuguese from pt-PT', resolveUiLang('auto', 'pt-PT') === 'pt')
  check('Auto falls back to English', resolveUiLang('auto', 'de-DE') === 'en')
  check('A set language wins', resolveUiLang('ar', 'fr-FR') === 'ar')
  setUiLang('ar')
  check('Arabic text with a value', t('Speaker {n}', { n: 2 }) === 'المتحدث 2', t('Speaker {n}', { n: 2 }))
  setUiLang('en')
  check('English fills values', t('Speaker {n}', { n: 3 }) === 'Speaker 3')
  check('Unknown text stays as written', t('Something new') === 'Something new')
  return failed()
}
