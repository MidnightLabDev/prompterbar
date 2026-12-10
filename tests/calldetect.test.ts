import { activeCallApps, appOf, changes, parseRegQuery } from '../src/main/callDetectCore'
import { suite } from './check'

// What `reg query HKCU\...\ConsentStore\microphone /s` prints (shortened).
const REG = `
HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone
    Value    REG_SZ    Allow

HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone\\MSTeams_8wekyb3d8bbwe
    Value    REG_SZ    Allow
    LastUsedTimeStart    REG_QWORD    0x1db4a5a1b2c3d4e
    LastUsedTimeStop    REG_QWORD    0x1db4a5a9b2c3d4e

HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone\\NonPackaged
    Value    REG_SZ    Allow

HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone\\NonPackaged\\C:#Users#Mayas#AppData#Roaming#Zoom#bin#Zoom.exe
    LastUsedTimeStart    REG_QWORD    0x1db4a6a1b2c3d4e
    LastUsedTimeStop    REG_QWORD    0x0

HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone\\NonPackaged\\C:#Program Files#Google#Chrome#Application#chrome.exe
    LastUsedTimeStart    REG_QWORD    0x1db4a6a1b2c3d4e
    LastUsedTimeStop    REG_QWORD    0x0

HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone\\NonPackaged\\C:#Program Files#PrompterBar#PrompterBar.exe
    LastUsedTimeStart    REG_QWORD    0x1db4a6a1b2c3d4e
    LastUsedTimeStop    REG_QWORD    0x0

HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone\\NonPackaged\\C:#Program Files#obs-studio#bin#64bit#obs64.exe
    LastUsedTimeStart    REG_QWORD    0x1db4a6a1b2c3d4e
    LastUsedTimeStop    REG_QWORD    0x0
`

export default function run(): number {
  const { check, failed } = suite()
  const entries = parseRegQuery(REG)
  check('reads the 5 apps with usage times', entries.length === 5, entries.map((e) => e.key))
  const active = activeCallApps(entries, 'C:\\Program Files\\PrompterBar\\PrompterBar.exe')
  check('Zoom and Chrome in use; Teams stopped; PrompterBar and OBS ignored', active.map((a) => a.id).sort().join(',') === 'Chrome,Zoom', active)
  check('Chrome is labelled as a call in the browser', !!active.find((a) => a.id === 'Chrome')?.browser)
  check('Teams (Store app) recognised', appOf('MSTeams_8wekyb3d8bbwe')?.id === 'Teams')
  check('classic Teams recognised', appOf('C:#Users#me#AppData#Local#Microsoft#Teams#current#Teams.exe')?.id === 'Teams')
  check('new Teams exe recognised', appOf('C:#Program Files#WindowsApps#MSTeams_24#ms-teams.exe')?.id === 'Teams')
  check('Webex recognised', appOf('C:#Users#me#AppData#Local#CiscoSparkLauncher#CiscoCollabHost.exe')?.id === 'Webex')
  check('Slack, Discord recognised', appOf('C:#Users#me#AppData#Local#slack#app-4.41.105#slack.exe')?.id === 'Slack' && appOf('C:#Users#me#AppData#Local#Discord#app-1.0.9#Discord.exe')?.id === 'Discord')
  check('other apps are not calls', appOf('C:#Windows#System32#SoundRecorder.exe') === null)
  const z = active.filter((a) => a.id === 'Zoom')
  const c1 = changes([], z)
  const c2 = changes(z, z)
  const c3 = changes(z, [])
  check('call start, still going, end', c1.started.length === 1 && !c2.started.length && !c2.ended.length && c3.ended[0]?.id === 'Zoom')
  check('empty or broken output gives nothing', parseRegQuery('ERROR: The system was unable to find the specified registry key or value.').length === 0)
  return failed()
}
