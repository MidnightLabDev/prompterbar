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
      ensureModel: (lang: string) => Promise<string>
      onModelProgress: (cb: (pct: number) => void) => void
    }
  }
}
