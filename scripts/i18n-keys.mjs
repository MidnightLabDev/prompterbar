// Lists every piece of text the app translates, and rebuilds src/renderer/src/locales/en.json.
// Usage: node scripts/i18n-keys.mjs          (rewrite en.json)
//        node scripts/i18n-keys.mjs --check  (only report keys missing from each language)
import ts from 'typescript'
import { readdirSync, readFileSync, writeFileSync, statSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const src = join(root, 'src/renderer/src')
const locales = join(src, 'locales')

/** Text in t('…') and tb('…') calls in the window's code. */
export function staticKeys() {
  const keys = new Set()
  const walk = (dir) => {
    for (const f of readdirSync(dir)) {
      const p = join(dir, f)
      if (statSync(p).isDirectory()) walk(p)
      else if (/\.(ts|tsx)$/.test(f) && !f.endsWith('.d.ts')) {
        const sf = ts.createSourceFile(f, readFileSync(p, 'utf8'), ts.ScriptTarget.Latest, true, f.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
        const visit = (n) => {
          if (ts.isCallExpression(n) && /^(t|tb)$/.test(n.expression.getText(sf)) && n.arguments[0] && (ts.isStringLiteral(n.arguments[0]) || ts.isNoSubstitutionTemplateLiteral(n.arguments[0]))) {
            const k = n.arguments[0].text.trim()
            if (k) keys.add(k)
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

/** Text that reaches t() from a variable: messages from the main process and file readers. */
export const DYNAMIC = JSON.parse(readFileSync(join(locales, 'dynamic.json'), 'utf8')).keys

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const all = [...new Set([...staticKeys(), ...DYNAMIC])].sort((a, b) => a.localeCompare(b, 'en'))
  if (process.argv.includes('--check')) {
    for (const f of readdirSync(locales).filter((x) => /^[a-z]{2}\.json$/.test(x) && x !== 'en.json')) {
      const d = JSON.parse(readFileSync(join(locales, f), 'utf8'))
      const missing = all.filter((k) => !d[k])
      console.log(`${f}: ${missing.length} missing`)
      for (const k of missing) console.log('   ' + k)
    }
  } else {
    writeFileSync(join(locales, 'en.json'), JSON.stringify(Object.fromEntries(all.map((k) => [k, k])), null, 2) + '\n')
    console.log(`en.json: ${all.length} keys`)
  }
}
