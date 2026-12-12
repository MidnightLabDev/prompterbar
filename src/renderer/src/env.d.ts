export {}

export type AiProvider = 'anthropic' | 'openai' | 'custom'
export interface AiConfig {
  provider: AiProvider
  model: string
  baseUrl: string
  hasKey: boolean
}
export interface AiJob {
  task: 'write' | 'translate' | 'rewrite' | 'recap' | 'brief' | 'talking'
  input: string
  tone?: string
  minutes?: number
  language?: string
  variant?: string
  other?: string
}

export interface Segment {
  start: number
  end: number
  text: string
  speaker?: 'you' | 'them'
}
export interface Recap {
  id: string
  title: string
  created: number
  duration: number
  channels: number
  status: 'recording' | 'recorded' | 'transcribing' | 'done' | 'error'
  error?: string
  language?: string
  model?: string
  engine?: string
  segments?: Segment[]
  summary?: string
  notes?: string
  people?: string[]
  suggest?: string[]
  source?: 'recorded' | 'imported'
  speakers?: Speakers
}
export interface SpeakerEntry {
  n: number
  name?: string
  personId?: string
  you?: boolean
  auto?: boolean
  score?: number
  c: number[]
  w: number
}
export interface Speakers {
  list: SpeakerEntry[]
  labels: number[]
  scope: 'them' | 'all'
  segCount: number
  at: number
}
export interface Person {
  id: string
  name: string
  company?: string
  role?: string
  email?: string
  notes?: string
  aliases: string[]
  cadence: number
  lastManual?: number
  created: number
  updated: number
}
export interface PersonSummary extends Person {
  calls: number
  last?: number
  days?: number
  dueIn?: number
  overdue: boolean
  openMe: number
  openThem: number
  overdueItems: number
  voices: number
}
export interface ActionItem {
  id: string
  personId: string
  text: string
  owes: 'me' | 'them'
  due?: string
  dueText?: string
  done: boolean
  doneAt?: number
  recapId?: string
  key?: string
  edited?: boolean
  created: number
}
export interface PersonCall {
  id: string
  title: string
  created: number
  duration: number
  language?: string
  summary?: string
  others: string[]
}
export interface PersonPage {
  person: PersonSummary
  calls: PersonCall[]
  items: ActionItem[]
}
export interface RecapPeople {
  linked: Person[]
  suggestions: { id: string; name: string; count: number; as: string }[]
}
export interface CalendarLink {
  id: string
  label: string
  host: string
  added: number
  fetchedAt?: number
  error?: string
  name?: string
}
export interface MeetingAttendee {
  name: string
  email: string
  organizer?: boolean
  personId?: string
  personName?: string
}
export interface Meeting {
  key: string
  title: string
  start: number
  end: number
  location: string
  description: string
  join?: { url: string; service: string }
  attendees: MeetingAttendee[]
  calendar: string
}
export interface CallApp {
  id: string
  label: string
  browser?: boolean
}
export interface IntegrationState {
  notion: boolean
  linear: boolean
  notionTarget: { id: string; type: 'database' | 'page'; title: string } | null
  linearTeam: { id: string; name: string; key: string } | null
  linearMode: 'each' | 'one'
  notionTranscript: boolean
}
export interface RecapExport {
  title: string
  created: number
  when: string
  people: string[]
  summary: string
  notes: string
  lines: string[]
}
type Res<T> = Promise<{ ok?: T; error?: string }>
export interface WhisperInfo {
  supported: boolean
  platform: string
  gpu: boolean
  engine: { variant: string; downloaded: boolean; size: string; label: string } | null
  defaultModel: string
  models: { id: string; label: string; note: string; size: string; downloaded: boolean }[]
  folder: string
}
export interface RecapProgress {
  id: string
  stage: 'engine' | 'model' | 'transcribe' | 'fallback' | 'segment' | 'speakers'
  pct?: number
  label?: string
  key?: string // the English text with {placeholders}, for translating
  vars?: Record<string, string | number>
  segment?: Segment
}

declare global {
  interface Window {
    bar: {
      onShortcut: (cb: (action: string) => void) => void
      setMode: (mode: 'edit' | 'prompt', displayId?: number) => void
      displays: () => Promise<{ id: number; label: string; primary: boolean }[]>
      clickerKeys: (on: boolean) => void
      remote: {
        start: () => Promise<{ url: string; qr: string } | { error: string }>
        stop: () => Promise<void>
        state: (s: Record<string, unknown>) => void
        onMessage: (cb: (text: string) => void) => void
      }
      setProtection: (on: boolean) => void
      setClickThrough: (on: boolean) => void
      recenter: () => void
      quit: () => void
      openExternal: (url: string) => void
      languages: () => Promise<{ id: string; label: string; sizeMb: number }[]>
      speechStart: (langs: string[]) => Promise<number>
      speechAudio: (pcm: ArrayBuffer) => void
      speechStop: () => void
      onSpeechText: (cb: (msg: { type: 'partial' | 'final'; text: string; lang: string }) => void) => void
      onUpdateReady: (cb: (version: string) => void) => void
      installUpdate: () => void
      appVersion: () => Promise<string>
      shortcutsBusy?: () => Promise<string[]>
      onModelProgress: (cb: (pct: number) => void) => void
      platform: string
      recaps: {
        list: (q: string) => Promise<Recap[]>
        get: (id: string) => Promise<Recap | null>
        update: (id: string, patch: Partial<Pick<Recap, 'title' | 'notes' | 'summary'>>) => Promise<Recap | null>
        remove: (id: string) => Promise<boolean>
        start: (channels: number, meta?: { title?: string; suggest?: string[] }) => Promise<string>
        chunk: (pcm: ArrayBuffer) => void
        stop: () => Promise<Recap | null>
        importStart: (title: string, created: number, fileName: string) => Promise<string>
        importChunk: (id: string, pcm: ArrayBuffer) => void
        importReset: (id: string) => Promise<boolean>
        importFinish: (id: string) => Promise<Recap | null>
        importCancel: (id: string) => Promise<boolean>
        info: () => Promise<WhisperInfo>
        transcribe: (id: string, opts: { model?: string; language?: string }) => Promise<{ recap: Recap | null; error?: string }>
        cancel: () => void
        onProgress: (cb: (m: RecapProgress) => void) => void
        saveFile: (name: string, ext: 'md' | 'txt', text: string) => Promise<string | null>
        pdf: (id: string, name: string, html: string) => Promise<string | null>
        reveal: (id?: string) => void
        play: (id: string) => void
      }
      people: {
        list: (q: string) => Promise<PersonSummary[]>
        get: (id: string) => Promise<PersonPage | null>
        save: (patch: Partial<Person>) => Promise<{ ok?: Person; error?: string }>
        remove: (id: string) => Promise<boolean>
        forgetVoice: (id: string) => Promise<boolean>
        merge: (keepId: string, otherId: string) => Promise<Person | null>
        saveItem: (patch: Partial<ActionItem>) => Promise<{ ok?: ActionItem; error?: string }>
        removeItem: (id: string) => Promise<boolean>
        forRecap: (recapId: string) => Promise<RecapPeople>
        setRecap: (recapId: string, ids: string[]) => Promise<Recap | null>
        dismiss: (recapId: string, personId: string) => Promise<void>
        briefInput: (id: string) => Promise<{ input: string; language: string; mixed: boolean } | null>
        saveFile: (name: string, text: string) => Promise<string | null>
      }
      integrations: {
        state: () => Promise<IntegrationState>
        save: (patch: Partial<{ notionToken: string; linearToken: string; notionTarget: IntegrationState['notionTarget']; linearTeam: IntegrationState['linearTeam']; linearMode: 'each' | 'one'; notionTranscript: boolean }>) => Promise<IntegrationState>
        test: (service: 'notion' | 'linear') => Res<string>
        notionTargets: (q: string) => Res<{ id: string; type: 'database' | 'page'; title: string }[]>
        linearTeams: () => Res<{ id: string; name: string; key: string }[]>
        sendNotion: (r: RecapExport, transcript: boolean) => Res<{ url: string }>
        sendLinear: (r: RecapExport, mode: 'each' | 'one') => Res<{ issues: { id: string; url: string; title: string }[] }>
      }
      speakers: {
        info: () => Promise<{ ready: boolean; downloadMb: number; libvosk: boolean }>
        find: (id: string) => Promise<{ recap?: Recap; error?: string }>
        cancel: () => void
        name: (id: string, n: number, who: { personId?: string; you?: boolean } | null) => Promise<Recap | null>
      }
      callDetect: {
        config: (on: boolean, muted: string[]) => Promise<{ supported: boolean; active: string[] }>
        onDetected: (cb: (a: CallApp) => void) => void
        onEnded: (cb: (a: CallApp) => void) => void
      }
      calendar: {
        links: () => Promise<CalendarLink[]>
        add: (url: string, label: string) => Promise<{ ok?: CalendarLink[]; events?: number; error?: string }>
        remove: (id: string) => Promise<CalendarLink[]>
        refresh: () => Promise<CalendarLink[]>
        upcoming: () => Promise<Meeting[]>
        current: () => Promise<Meeting | null>
        talkingInput: (key: string) => Promise<{ input: string; plain: string; language: string } | null>
        addPerson: (name: string, email: string) => Promise<{ ok?: Person; error?: string }>
        onUpdated: (cb: () => void) => void
      }
      ai: {
        config: () => Promise<AiConfig>
        save: (patch: Partial<AiConfig> & { key?: string }) => Promise<AiConfig>
        models: () => Promise<{ models?: string[]; error?: string }>
        run: (job: AiJob) => Promise<number>
        cancel: (id: number) => void
        onChunk: (cb: (m: { id: number; text: string }) => void) => void
        onDone: (cb: (m: { id: number; error?: string }) => void) => void
      }
    }
  }
}
