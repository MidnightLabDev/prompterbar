// Noticing a call: on Windows, which apps are using the microphone right now. No Electron, so it can be tested.
// Windows keeps a list per app under HKCU\...\CapabilityAccessManager\ConsentStore\microphone
// (desktop apps under NonPackaged, Store apps by package name). An app with LastUsedTimeStop = 0
// has the microphone open now.

export const MIC_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone'

export interface MicEntry {
  key: string // the app's registry key name (exe path with # for \, or a package name)
  start: bigint
  stop: bigint
}

/** Reads the output of `reg query <MIC_KEY> /s`. */
export function parseRegQuery(out: string): MicEntry[] {
  const list: MicEntry[] = []
  let cur: MicEntry | null = null
  for (const raw of out.split(/\r?\n/)) {
    const line = raw.trimEnd()
    if (/^HKEY_/i.test(line)) {
      cur = { key: line.split('\\').pop() ?? '', start: 0n, stop: 0n }
      list.push(cur)
      continue
    }
    const m = line.match(/^\s+(LastUsedTimeStart|LastUsedTimeStop)\s+REG_QWORD\s+(0x[0-9a-f]+)/i)
    if (m && cur) {
      const v = BigInt(m[2])
      if (/start/i.test(m[1])) cur.start = v
      else cur.stop = v
    }
  }
  // Only keys that hold usage times are apps (the parent keys hold none).
  return list.filter((e) => e.start > 0n)
}

export interface CallApp {
  id: string // stable name used for "don't ask for this app"
  label: string // shown in the nudge
  browser?: boolean
}

const APPS: { re: RegExp; app: CallApp }[] = [
  { re: /(^|#)zoom(\.exe)?$/i, app: { id: 'Zoom', label: 'Zoom' } },
  { re: /(^|#)(ms-teams|teams)\.exe$|^MSTeams_|^MicrosoftTeams_/i, app: { id: 'Teams', label: 'Teams' } },
  { re: /(^|#)(CiscoCollabHost|webexmta|atmgr|webex|CiscoWebExStart)\.exe$|Cisco.*Webex/i, app: { id: 'Webex', label: 'Webex' } },
  { re: /(^|#)slack\.exe$|^91750D7E\.Slack_/i, app: { id: 'Slack', label: 'Slack' } },
  { re: /(^|#)discord\.exe$/i, app: { id: 'Discord', label: 'Discord' } },
  { re: /WhatsApp/i, app: { id: 'WhatsApp', label: 'WhatsApp' } },
  { re: /(^|#)skype\.exe$|^Microsoft\.SkypeApp_/i, app: { id: 'Skype', label: 'Skype' } },
  { re: /(^|#)(GoTo|g2mcomm|g2mstart)\.exe$/i, app: { id: 'GoTo', label: 'GoTo Meeting' } },
  { re: /(^|#)RingCentral\.exe$/i, app: { id: 'RingCentral', label: 'RingCentral' } },
  { re: /(^|#)chrome\.exe$/i, app: { id: 'Chrome', label: 'Chrome (Google Meet or another call in your browser)', browser: true } },
  { re: /(^|#)msedge\.exe$/i, app: { id: 'Edge', label: 'Edge (Teams, Meet or another call in your browser)', browser: true } },
  { re: /(^|#)firefox\.exe$/i, app: { id: 'Firefox', label: 'Firefox (a call in your browser)', browser: true } },
  { re: /(^|#)brave\.exe$/i, app: { id: 'Brave', label: 'Brave (a call in your browser)', browser: true } },
  { re: /(^|#)(opera|vivaldi|arc)\.exe$/i, app: { id: 'Browser', label: 'your browser (a call in your browser)', browser: true } }
]

/** Which call app a registry entry belongs to (null for apps that aren't for calls, and for PrompterBar itself). */
export function appOf(key: string, ownExe = ''): CallApp | null {
  const k = key.replace(/\\/g, '#')
  if (ownExe && k.toLowerCase() === ownExe.replace(/[\\/:]/g, (c) => (c === ':' ? ':' : '#')).toLowerCase()) return null
  if (/prompterbar|electron\.exe$/i.test(k)) return null
  return APPS.find((a) => a.re.test(k))?.app ?? null
}

/** The call apps using the microphone right now. */
export function activeCallApps(entries: MicEntry[], ownExe = ''): CallApp[] {
  const out = new Map<string, CallApp>()
  for (const e of entries) {
    if (e.stop !== 0n) continue
    const a = appOf(e.key, ownExe)
    if (a) out.set(a.id, a)
  }
  return [...out.values()]
}

/** Compares two polls: apps that just started and just stopped using the microphone. */
export function changes(before: CallApp[], now: CallApp[]): { started: CallApp[]; ended: CallApp[] } {
  const b = new Set(before.map((x) => x.id))
  const n = new Set(now.map((x) => x.id))
  return { started: now.filter((x) => !b.has(x.id)), ended: before.filter((x) => !n.has(x.id)) }
}
