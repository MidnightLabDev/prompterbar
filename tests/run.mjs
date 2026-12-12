// Runs the tests in tests/*.test.ts: each file is bundled with esbuild and run with Node.
// Usage: npm test
import { build } from 'esbuild'
import { readdirSync, mkdirSync, rmSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath, pathToFileURL } from 'url'

const here = dirname(fileURLToPath(import.meta.url))
const out = join(here, '.out')
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
const only = process.argv[2]
let failed = 0
for (const f of readdirSync(here).filter((x) => x.endsWith('.test.ts') && (!only || x.includes(only)))) {
  const file = join(out, f.replace(/\.ts$/, '.mjs'))
  await build({ entryPoints: [join(here, f)], outfile: file, bundle: true, platform: 'node', format: 'esm', logLevel: 'error', external: ['electron', 'koffi', 'qrcode', 'typescript'] })
  console.log(`\n# ${f}`)
  const mod = await import(pathToFileURL(file).href)
  failed += await mod.default()
}
rmSync(out, { recursive: true, force: true })
console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed')
process.exit(failed ? 1 : 0)
