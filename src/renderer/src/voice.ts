import { micConstraints } from './mic'

// Microphone capture. The audio goes to the offline speech engine in the main process.

export interface VoiceHandle {
  stop: () => void
}

// Which voice packs a script needs: Arabic letters → Arabic, Latin letters → English.
export function languagesFor(script: string, choice: string): string[] {
  if (choice !== 'auto') return [choice]
  const langs: string[] = []
  if (/[\u0600-\u06FF]/.test(script)) langs.push('ar')
  if (/[A-Za-z]/.test(script)) langs.push('en')
  return langs.length ? langs : ['en']
}

export async function startListening(
  langs: string[],
  micId: string,
  onWords: (words: string[]) => void,
  onStatus: (status: string) => void
): Promise<VoiceHandle> {
  onStatus('Getting the voice pack ready…')
  const rate = await window.bar.speechStart(langs)

  // Each language keeps its own stream of heard words.
  const finalWords: Record<string, string[]> = {}
  window.bar.onSpeechText((msg) => {
    const heard = msg.text.split(/\s+/).filter(Boolean)
    const done = finalWords[msg.lang] ?? []
    if (msg.type === 'final') {
      finalWords[msg.lang] = [...done, ...heard].slice(-10)
      onWords(finalWords[msg.lang])
    } else {
      onWords([...done, ...heard].slice(-10))
    }
  })

  const stream = await navigator.mediaDevices.getUserMedia({
    video: false,
    audio: micConstraints(micId)
  })
  // Chromium resamples the mic to the rate the speech engine wants.
  const ctx = new AudioContext({ sampleRate: rate })
  const source = ctx.createMediaStreamSource(stream)
  const node = ctx.createScriptProcessor(4096, 1, 1)
  node.onaudioprocess = (e) => {
    const f32 = e.inputBuffer.getChannelData(0)
    const i16 = new Int16Array(f32.length)
    for (let i = 0; i < f32.length; i++) {
      const v = Math.max(-1, Math.min(1, f32[i]))
      i16[i] = v < 0 ? v * 0x8000 : v * 0x7fff
    }
    window.bar.speechAudio(i16.buffer)
  }
  source.connect(node)
  node.connect(ctx.destination)
  onStatus('Listening')

  return {
    stop: () => {
      node.disconnect()
      source.disconnect()
      stream.getTracks().forEach((t) => t.stop())
      ctx.close()
      window.bar.speechStop()
    }
  }
}
