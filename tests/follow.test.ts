import { suite } from './check'
import { tokenise, advance } from '../src/renderer/src/follow'
import { languagesFor, guessLatin } from '../src/renderer/src/voice'

export default async function (): Promise<number> {
  const { check, failed } = suite()

  const fr = tokenise('Bonjour à tous, je suis très heureux de présenter notre équipe.').words
  check('French follows without accents', advance(fr, 0, ['bonjour', 'a', 'tous', 'je']) === 4, advance(fr, 0, ['bonjour', 'a', 'tous', 'je']))
  check('French follows with accents', advance(fr, 4, ['suis', 'très', 'heureux']) === 7)

  const zh = tokenise('大家好，今天我们来介绍新的产品。')
  check('Chinese splits into characters', zh.words.length >= 12, zh.words)
  check('Chinese text is kept whole', zh.tokens.map((t) => t.text).join('') === '大家好，今天我们来介绍新的产品。')
  check('Chinese follows Vosk words', advance(zh.words, 0, ['大家', '好', '今天', '我们']) === 7, advance(zh.words, 0, ['大家', '好', '今天', '我们']))

  const de = tokenise('Wir freuen uns über die Größe des Marktes.').words
  check('German umlauts match', advance(de, 0, ['wir', 'freuen', 'uns', 'uber']) === 4)

  check('Auto: French script', guessLatin('Bonjour à tous, nous sommes là pour vous et pour les équipes dans la ville.') === 'fr')
  check('Auto: Spanish script', guessLatin('Hola a todos, es un placer estar con ustedes para hablar de los planes del equipo.') === 'es')
  check('Auto: English script', guessLatin('Hello everyone, this is the plan and we are going to talk with you.') === 'en')
  check('Auto: Arabic + English', JSON.stringify(languagesFor('مرحبا بكم and welcome to the show', 'auto')) === '["ar","en"]')
  check('Auto: Russian', languagesFor('Привет всем', 'auto')[0] === 'ru')
  check('Auto: Japanese', languagesFor('こんにちは皆さん', 'auto')[0] === 'ja')
  check('Auto: Korean', languagesFor('안녕하세요 여러분', 'auto')[0] === 'ko')
  check('Manual choice wins', languagesFor('Hello', 'tr')[0] === 'tr')
  return failed()
}
