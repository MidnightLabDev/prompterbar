export {}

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
    }
  }
}
