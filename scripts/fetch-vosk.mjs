// Downloads the offline speech engine (libvosk, Apache 2.0) for this computer into vendor/vosk.
// Runs automatically after `npm install`.
import { existsSync, mkdirSync, readdirSync, copyFileSync, rmSync, writeFileSync } from 'fs'
import { join, dirname } from 'path'
import { fileURLToPath } from 'url'
import extract from 'extract-zip'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'vendor', 'vosk')

const tag = {
  'win32-x64': 'win_amd64',
  'darwin-x64': 'macosx_10_6_universal2',
  'darwin-arm64': 'macosx_10_6_universal2',
  'linux-x64': 'manylinux_2_12_x86_64',
  'linux-arm64': 'manylinux2014_aarch64'
}[`${process.platform}-${process.arch}`]

const libName = process.platform === 'win32' ? 'libvosk.dll' : process.platform === 'darwin' ? 'libvosk.dylib' : 'libvosk.so'

// The Mac build is only published for 0.3.44; the C API is the same.
const VERSION = process.platform === 'darwin' ? '0.3.44' : '0.3.45'

if (existsSync(join(out, libName))) process.exit(0)
if (!tag) {
  console.warn(`[vosk] No speech engine build for ${process.platform}-${process.arch}; voice-follow will be off.`)
  process.exit(0)
}

const meta = await (await fetch(`https://pypi.org/pypi/vosk/${VERSION}/json`)).json()
const wheel = meta.urls.find((u) => u.filename.includes(tag))
if (!wheel) throw new Error(`[vosk] No wheel for ${tag}`)
console.log(`[vosk] Downloading ${wheel.filename}…`)
const buf = Buffer.from(await (await fetch(wheel.url)).arrayBuffer())
const tmp = join(root, 'vendor', '.vosk-tmp')
rmSync(tmp, { recursive: true, force: true })
mkdirSync(tmp, { recursive: true })
writeFileSync(join(tmp, 'w.zip'), buf)
await extract(join(tmp, 'w.zip'), { dir: tmp })
mkdirSync(out, { recursive: true })
for (const f of readdirSync(join(tmp, 'vosk'))) {
  if (/\.(dll|so|dylib)$/.test(f)) copyFileSync(join(tmp, 'vosk', f), join(out, f))
  // The Mac wheel names its library libvosk.dyld.
  if (f === 'libvosk.dyld') copyFileSync(join(tmp, 'vosk', f), join(out, 'libvosk.dylib'))
}
rmSync(tmp, { recursive: true, force: true })
console.log(`[vosk] Speech engine ready in vendor/vosk`)
