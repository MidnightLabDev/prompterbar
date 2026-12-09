// 16 kHz, 16-bit WAV files for call recordings (the format the speech engine reads directly).
import { closeSync, openSync, statSync, writeSync } from 'fs'

export const RATE = 16000

export function wavHeader(dataBytes: number, channels: number): Buffer {
  const h = Buffer.alloc(44)
  h.write('RIFF', 0)
  h.writeUInt32LE(36 + dataBytes, 4)
  h.write('WAVE', 8)
  h.write('fmt ', 12)
  h.writeUInt32LE(16, 16)
  h.writeUInt16LE(1, 20) // PCM
  h.writeUInt16LE(channels, 22)
  h.writeUInt32LE(RATE, 24)
  h.writeUInt32LE(RATE * channels * 2, 28)
  h.writeUInt16LE(channels * 2, 32)
  h.writeUInt16LE(16, 34)
  h.write('data', 36)
  h.writeUInt32LE(dataBytes, 40)
  return h
}

/** Write the real sizes into the header once recording ends (also repairs a recording cut off by a crash). Returns seconds. */
export function finishWav(file: string, channels: number): number {
  const bytes = Math.max(0, statSync(file).size - 44)
  const fd = openSync(file, 'r+')
  writeSync(fd, wavHeader(bytes, channels), 0, 44, 0)
  closeSync(fd)
  return bytes / (channels * 2 * RATE)
}
