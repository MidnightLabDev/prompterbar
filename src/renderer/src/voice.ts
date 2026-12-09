import { createModel } from 'vosk-browser'

type Model = Awaited<ReturnType<typeof createModel>>

export interface VoiceHandle {
  stop: () => void
}

let model: Model | null = null
let modelLang = ''

export async function startListening(
  lang: string,
  onWords: (words: string[]) => void,
  onStatus: (status: string) => void
): Promise<VoiceHandle> {
  if (!model || modelLang !== lang) {
    onStatus('Getting the voice pack ready…')
    const url = await window.bar.ensureModel(lang)
    onStatus('Loading voice pack…')
    model?.terminate()
    model = await createModel(url)
    modelLang = lang
  }

  const stream = await navigator.mediaDevices.getUserMedia({
    video: false,
    audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 }
  })
  const ctx = new AudioContext()
  const recognizer = new model.KaldiRecognizer(ctx.sampleRate)

  let finalWords: string[] = []
  recognizer.on('result', (msg: any) => {
    const text: string = msg?.result?.text ?? ''
    if (text) {
      finalWords = [...finalWords, ...text.split(/\s+/)].slice(-10)
      onWords(finalWords)
    }
  })
  recognizer.on('partialresult', (msg: any) => {
    const partial: string = msg?.result?.partial ?? ''
    if (partial) onWords([...finalWords, ...partial.split(/\s+/)].slice(-10))
  })

  const source = ctx.createMediaStreamSource(stream)
  const node = ctx.createScriptProcessor(4096, 1, 1)
  node.onaudioprocess = (e) => {
    try {
      recognizer.acceptWaveform(e.inputBuffer)
    } catch {
      /* ignore a dropped chunk */
    }
  }
  source.connect(node)
  node.connect(ctx.destination)
  onStatus('Listening')

  return {
    stop: () => {
      node.disconnect()
      source.disconnect()
      stream.getTracks().forEach((t) => t.stop())
      recognizer.remove()
      ctx.close()
    }
  }
}
