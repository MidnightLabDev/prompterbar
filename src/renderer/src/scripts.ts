import { t } from './i18n'
// The saved scripts library, kept on this computer.

export interface Script {
  id: string
  title: string
  text: string
  updated: number
}

const KEY = 'prompterbar.scripts.v1'

export function loadScripts(): Script[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]')
  } catch {
    return []
  }
}

export function saveScripts(list: Script[]): void {
  localStorage.setItem(KEY, JSON.stringify(list))
}

export function newId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
}

export function titleOf(text: string, fallback = t('Untitled script')): string {
  const line = text.split('\n').map((l) => l.replace(/^#+\s*/, '').trim()).find(Boolean)
  if (!line) return fallback
  return line.length > 40 ? line.slice(0, 40) + '…' : line
}

// Read a .txt, .md or .docx file into plain text.
export async function readScriptFile(file: File): Promise<string> {
  const name = file.name.toLowerCase()
  if (name.endsWith('.docx')) {
    const mammoth = await import('mammoth')
    const { value } = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })
    return value.replace(/\n{3,}/g, '\n\n').trim()
  }
  if (name.endsWith('.txt') || name.endsWith('.md') || file.type.startsWith('text/')) return (await file.text()).trim()
  throw new Error(t('PrompterBar can open .txt, .md and .docx files'))
}
