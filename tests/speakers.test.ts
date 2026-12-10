import { readFileSync } from 'fs'
import { join } from 'path'
import { cluster, cosine, matchSpeakers } from '../src/main/speakerCore'
import { suite } from './check'

// Real voice fingerprints from 10 LibriSpeech readers (5 women, 5 men), about 7 lines each.
const data: { speaker: string; frames: number; v: number[] }[] = JSON.parse(readFileSync(join(process.cwd(), 'tests', 'fixtures', 'xvectors.json'), 'utf8')).items

export default function run(): number {
  const { check, failed } = suite()
  const speakers = [...new Set(data.map((x) => x.speaker))]
  // Every single, pair and many triples of readers, like the other side of a call.
  const combos: string[][] = []
  for (let i = 0; i < speakers.length; i++) {
    combos.push([speakers[i]])
    for (let j = i + 1; j < speakers.length; j++) {
      combos.push([speakers[i], speakers[j]])
      for (let k = j + 1; k < speakers.length; k += 3) combos.push([speakers[i], speakers[j], speakers[k]])
    }
  }
  let exact = 0
  let mixed = 0
  let total = 0
  for (const c of combos) {
    const items = data.filter((x) => c.includes(x.speaker))
    const r = cluster(items.map((x) => ({ v: x.v, w: x.frames })))
    if (r.centroids.length === c.length) exact++
    const groups = new Map<number, Map<string, number>>()
    items.forEach((x, i) => {
      const g = groups.get(r.labels[i]) ?? new Map()
      g.set(x.speaker, (g.get(x.speaker) ?? 0) + 1)
      groups.set(r.labels[i], g)
    })
    for (const g of groups.values()) {
      const counts = [...g.values()]
      mixed += counts.reduce((a, b) => a + b, 0) - Math.max(...counts)
    }
    total += items.length
  }
  check(`right number of speakers in ${exact}/${combos.length} simulated calls`, exact >= combos.length * 0.95, exact)
  check(`lines given to the wrong speaker: ${((100 * mixed) / total).toFixed(1)}%`, mixed / total < 0.03)

  // Voices remembered from one call are recognised in another (first 3 lines saved, the rest heard later).
  const prints = speakers.slice(0, 4).map((s) => ({ personId: s, v: cluster(data.filter((x) => x.speaker === s).slice(0, 3).map((x) => ({ v: x.v, w: x.frames }))).centroids[0] }))
  let right = 0
  let wrong = 0
  for (const s of speakers) {
    const later = data.filter((x) => x.speaker === s).slice(3)
    const c = cluster(later.map((x) => ({ v: x.v, w: x.frames }))).centroids[0]
    const m = matchSpeakers([c], prints)[0]
    if (m?.personId === s) right++
    else if (m) wrong++
  }
  check(`saved voices recognised later: ${right}/4 right, ${wrong} wrong guesses for 6 unknown voices`, right >= 3 && wrong === 0, { right, wrong })
  check('a voice is most like itself', cosine(data[0].v, data[0].v) > 0.999)
  check('lines too short to judge stay unlabelled', cluster([null, { v: data[0].v, w: 50 }]).labels[0] === -1)
  return failed()
}
