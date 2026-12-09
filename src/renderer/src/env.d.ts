export {}

export type AiProvider = 'anthropic' | 'openai' | 'custom'
export interface AiConfig {
  provider: AiProvider
  model: string
  baseUrl: string
  hasKey: boolean
}
export interface AiJob {
  task: 'write' | 'translate' | 'rewrite'
  input: string
  tone?: string
  minutes?: number
  language?: string
  dialect?: string
}

declare global {
  interface Window {
    bar: {
      onShortcut: (cb: (action: string) => void) => void
      setMode: (mode: 'edit' | 'prompt') => void
      setProtection: (on: boolean) => void
      setClickThrough: (on: boolean) => void
      recenter: () => void
      quit: () => void
      languages: () => Promise<{ id: string; label: string; sizeMb: number }[]>
      speechStart: (langs: string[]) => Promise<number>
      speechAudio: (pcm: ArrayBuffer) => void
      speechStop: () => void
      onSpeechText: (cb: (msg: { type: 'partial' | 'final'; text: string; lang: string }) => void) => void
      onUpdateReady: (cb: (version: string) => void) => void
      installUpdate: () => void
      appVersion: () => Promise<string>
      onModelProgress: (cb: (pct: number) => void) => void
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
