// Microphone level meter: powers the level bar, the glow while prompting, and Talk mode.

export interface MicMeter {
  stop: () => void
}

export async function listMics(): Promise<MediaDeviceInfo[]> {
  let mics = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput')
  if (mics.length && !mics[0].label) {
    // Names appear only after the mic has been opened once.
    const s = await navigator.mediaDevices.getUserMedia({ audio: true })
    s.getTracks().forEach((t) => t.stop())
    mics = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audioinput')
  }
  return mics.filter((d) => d.deviceId !== 'default' && d.deviceId !== 'communications')
}

export function micConstraints(micId: string): MediaTrackConstraints {
  return {
    deviceId: micId ? { exact: micId } : undefined,
    echoCancellation: true,
    noiseSuppression: true,
    channelCount: 1
  }
}

/** Calls onLevel(0..1) about 15 times a second. */
export async function startMeter(micId: string, onLevel: (level: number) => void): Promise<MicMeter> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: micConstraints(micId) })
  const ctx = new AudioContext()
  const analyser = ctx.createAnalyser()
  analyser.fftSize = 1024
  ctx.createMediaStreamSource(stream).connect(analyser)
  const buf = new Float32Array(analyser.fftSize)
  let smooth = 0
  const timer = window.setInterval(() => {
    analyser.getFloatTimeDomainData(buf)
    let sum = 0
    for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i]
    const rms = Math.sqrt(sum / buf.length)
    const level = Math.min(1, Math.sqrt(rms) * 2.2) // perceptual-ish 0..1
    smooth = level > smooth ? level : smooth * 0.8 + level * 0.2
    onLevel(smooth)
  }, 66)
  return {
    stop: () => {
      clearInterval(timer)
      stream.getTracks().forEach((t) => t.stop())
      ctx.close()
    }
  }
}
