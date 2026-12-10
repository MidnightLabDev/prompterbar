// Send a recap to Notion or Linear with your own token. Tokens are encrypted with the system keychain.
// Nothing is sent until you press a button (test, choose a destination, or send).
import { app, ipcMain } from 'electron'
import { existsSync, readFileSync, writeFileSync } from 'fs'
import { join } from 'path'
import { decrypt, encrypt } from './secure'
import { chunks, linearIssues, notionPage, notionProperties, notionTitle, RecapExport } from './integrationsCore'

type Service = 'notion' | 'linear'
interface Stored {
  tokens: Partial<Record<Service, string>> // encrypted
  notionTarget?: { id: string; type: 'database' | 'page'; title: string }
  linearTeam?: { id: string; name: string; key: string }
  linearMode?: 'each' | 'one'
  notionTranscript?: boolean
}

// The addresses can be pointed elsewhere for testing only.
const NOTION = process.env.PROMPTERBAR_NOTION_API || 'https://api.notion.com'
const LINEAR = process.env.PROMPTERBAR_LINEAR_API || 'https://api.linear.app/graphql'

const file = (): string => join(app.getPath('userData'), 'integrations.json')
function read(): Stored {
  try {
    if (existsSync(file())) return { tokens: {}, ...JSON.parse(readFileSync(file(), 'utf8')) }
  } catch {
    /* start fresh */
  }
  return { tokens: {} }
}
function write(s: Stored): void {
  writeFileSync(file(), JSON.stringify(s))
}
function publicState(s = read()) {
  return {
    notion: !!decrypt(s.tokens.notion),
    linear: !!decrypt(s.tokens.linear),
    notionTarget: s.notionTarget ?? null,
    linearTeam: s.linearTeam ?? null,
    linearMode: s.linearMode ?? 'each',
    notionTranscript: s.notionTranscript ?? true
  }
}

async function timed(url: string, init: RequestInit): Promise<Response> {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), 30000)
  try {
    return await fetch(url, { ...init, signal: ctl.signal })
  } catch (e: any) {
    throw new Error(ctl.signal.aborted ? 'The service took too long to answer.' : `Could not reach the service (${e?.cause?.code ?? e?.message ?? e}). Are you online?`)
  } finally {
    clearTimeout(t)
  }
}

// ---------- Notion ----------

async function notion(path: string, method: string, body?: unknown) {
  const token = decrypt(read().tokens.notion)
  if (!token) throw new Error('Add your Notion token in Settings first.')
  const res = await timed(NOTION + path, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Notion-Version': '2022-06-28', 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  })
  const j: any = await res.json().catch(() => ({}))
  if (!res.ok) {
    if (res.status === 401) throw new Error('Notion did not accept the token. Check it in Settings.')
    if (res.status === 404 || j?.code === 'object_not_found') throw new Error('Notion could not find that page or database. Open it in Notion → ••• → Connections and add your integration, then try again.')
    if (res.status === 429) throw new Error('Notion asked to slow down. Try again in a minute.')
    throw new Error(`Notion: ${j?.message ?? res.statusText}`)
  }
  return j
}

async function notionTest(): Promise<string> {
  const me = await notion('/v1/users/me', 'GET')
  return me?.bot?.workspace_name ? `Connected to ${me.bot.workspace_name}` : `Connected as ${me?.name ?? 'your integration'}`
}

async function notionTargets(query: string) {
  const j = await notion('/v1/search', 'POST', { query: query || undefined, page_size: 30, sort: { direction: 'descending', timestamp: 'last_edited_time' } })
  return (j.results ?? [])
    .filter((o: any) => o.object === 'database' || o.object === 'page')
    .filter((o: any) => !(o.object === 'page' && o.parent?.type === 'database_id')) // rows of a database aren't good destinations
    .map((o: any) => ({ id: o.id, type: o.object, title: notionTitle(o) }))
}

async function sendNotion(r: RecapExport, includeTranscript: boolean): Promise<{ url: string }> {
  const s = read()
  const target = s.notionTarget
  if (!target) throw new Error('Choose where in Notion to put recaps first.')
  const page = notionPage(r)
  let properties: Record<string, unknown>
  if (target.type === 'database') {
    const db = await notion(`/v1/databases/${target.id}`, 'GET')
    properties = notionProperties(db.properties ?? null, r)
  } else properties = notionProperties(null, r)
  const first = page.children.slice(0, 100)
  const created = await notion('/v1/pages', 'POST', {
    parent: target.type === 'database' ? { database_id: target.id } : { page_id: target.id },
    properties,
    children: first
  })
  for (const part of chunks(page.children.slice(100), 100)) await notion(`/v1/blocks/${created.id}/children`, 'PATCH', { children: part })
  if (includeTranscript && page.transcript.length) {
    const [head, ...rest] = chunks(page.transcript, 100)
    const t = await notion(`/v1/blocks/${created.id}/children`, 'PATCH', {
      children: [{ object: 'block', type: 'toggle', toggle: { rich_text: [{ type: 'text', text: { content: 'Transcript' } }], children: head } }]
    })
    const toggleId = t.results?.[t.results.length - 1]?.id
    if (toggleId) for (const part of rest) await notion(`/v1/blocks/${toggleId}/children`, 'PATCH', { children: part })
  }
  return { url: created.url }
}

// ---------- Linear ----------

async function linear(query: string, variables?: Record<string, unknown>) {
  const key = decrypt(read().tokens.linear)
  if (!key) throw new Error('Add your Linear API key in Settings first.')
  const res = await timed(LINEAR, { method: 'POST', headers: { Authorization: key, 'content-type': 'application/json' }, body: JSON.stringify({ query, variables }) })
  const j: any = await res.json().catch(() => ({}))
  if (res.status === 401 || /authenticat/i.test(j?.errors?.[0]?.message ?? '')) throw new Error('Linear did not accept the API key. Check it in Settings.')
  if (!res.ok || j.errors?.length) throw new Error(`Linear: ${j?.errors?.[0]?.message ?? res.statusText}`)
  return j.data
}

async function linearTest(): Promise<string> {
  const d = await linear('query { viewer { name } organization { name } }')
  return `Connected to ${d.organization?.name ?? 'Linear'} as ${d.viewer?.name ?? 'you'}`
}

async function linearTeams() {
  const d = await linear('query { teams(first: 100) { nodes { id name key } } }')
  return d.teams?.nodes ?? []
}

async function sendLinear(r: RecapExport, mode: 'each' | 'one'): Promise<{ issues: { id: string; url: string; title: string }[] }> {
  const team = read().linearTeam
  if (!team) throw new Error('Choose a Linear team first.')
  const list = linearIssues(r, mode)
  if (!list.length) throw new Error('This summary has no open action items. Choose "one issue" to send it anyway, or summarise the call first.')
  const out: { id: string; url: string; title: string }[] = []
  for (const it of list) {
    const d = await linear('mutation($input: IssueCreateInput!) { issueCreate(input: $input) { success issue { identifier url title } } }', {
      input: { teamId: team.id, title: it.title, description: it.description, ...(it.dueDate ? { dueDate: it.dueDate } : {}) }
    })
    const issue = d.issueCreate?.issue
    if (!d.issueCreate?.success || !issue) throw new Error(`Linear did not create "${it.title}". ${out.length} of ${list.length} were created.`)
    out.push({ id: issue.identifier, url: issue.url, title: issue.title })
  }
  return { issues: out }
}

// ---------- IPC ----------

export function registerIntegrationIpc(): void {
  const safe = async <T>(f: () => Promise<T>) => {
    try {
      return { ok: await f() }
    } catch (e: any) {
      return { error: e?.message ?? String(e) }
    }
  }
  ipcMain.handle('int-state', () => publicState())
  ipcMain.handle('int-save', (_e, patch: Partial<{ notionToken: string; linearToken: string; notionTarget: Stored['notionTarget'] | null; linearTeam: Stored['linearTeam'] | null; linearMode: 'each' | 'one'; notionTranscript: boolean }>) => {
    const s = read()
    if (patch.notionToken !== undefined) {
      if (patch.notionToken.trim()) s.tokens.notion = encrypt(patch.notionToken.trim())
      else {
        delete s.tokens.notion
        delete s.notionTarget
      }
    }
    if (patch.linearToken !== undefined) {
      if (patch.linearToken.trim()) s.tokens.linear = encrypt(patch.linearToken.trim())
      else {
        delete s.tokens.linear
        delete s.linearTeam
      }
    }
    if (patch.notionTarget !== undefined) s.notionTarget = patch.notionTarget ?? undefined
    if (patch.linearTeam !== undefined) s.linearTeam = patch.linearTeam ?? undefined
    if (patch.linearMode) s.linearMode = patch.linearMode
    if (patch.notionTranscript !== undefined) s.notionTranscript = patch.notionTranscript
    write(s)
    return publicState(s)
  })
  ipcMain.handle('int-test', (_e, service: Service) => safe(() => (service === 'notion' ? notionTest() : linearTest())))
  ipcMain.handle('notion-targets', (_e, q: string) => safe(() => notionTargets(q)))
  ipcMain.handle('linear-teams', () => safe(() => linearTeams()))
  ipcMain.handle('send-notion', (_e, r: RecapExport, transcript: boolean) => safe(() => sendNotion(r, transcript)))
  ipcMain.handle('send-linear', (_e, r: RecapExport, mode: 'each' | 'one') => safe(() => sendLinear(r, mode)))
}
