import { linearIssues, mdToBlocks, notionPage, notionProperties, rich } from '../src/main/integrationsCore'
import { suite } from './check'

const r = {
  title: 'Weekly sync with Lena',
  created: Date.UTC(2026, 11, 7, 10),
  when: 'Mon 7 Dec 2026, 10:00 · 32:14',
  people: ['Lena Ortiz', 'Tom Becker'],
  summary: `## Summary\n- Northwind wants the **annual plan** for 40 seats.\n- Security review is the last step.\n## Decisions\n- Go with the annual plan.\n## Action items\n- [ ] Send the updated pricing deck — Owner: You — Due: 2026-12-11\n- [ ] Share usage numbers — Owner: Lena\n- [x] Book the follow-up — Owner: Tom`,
  notes: 'Lena has a new puppy.',
  lines: Array.from({ length: 250 }, (_, i) => `[00:${String(i % 60).padStart(2, '0')}] ${i % 2 ? 'Lena Ortiz' : 'You'}: line ${i}`)
}

export default function run(): number {
  const { check, failed } = suite()
  const page = notionPage(r)
  const types = page.children.map((b) => b.type)
  check('Notion page: meta, headings, bullets, to-dos, notes', types[0] === 'paragraph' && types.includes('heading_2') && types.filter((t) => t === 'to_do').length === 3 && types.includes('bulleted_list_item'), types)
  check('done items are ticked', page.children.filter((b) => b.type === 'to_do').map((b) => b.to_do.checked).join() === 'false,false,true')
  check('bold kept', page.children.some((b) => b.bulleted_list_item?.rich_text?.some((t: any) => t.annotations?.bold && t.text.content === 'annual plan')))
  check('transcript lines become blocks for the toggle', page.transcript.length === 250)
  const long = rich('x'.repeat(4500))
  check('text over 2000 characters is split', long.length === 3 && long.every((t) => t.text.content.length <= 2000))
  check('Arabic headings and checkboxes', mdToBlocks('## المهام\n- [ ] إرسال العرض').map((b) => b.type).join() === 'heading_2,to_do')
  const props: any = notionProperties({ Name: { type: 'title' }, When: { type: 'date' }, Attendees: { type: 'multi_select' }, Status: { type: 'select' } }, r)
  check('database: title, date and people columns filled', props.Name.title[0].text.content === r.title && props.When.date.start.startsWith('2026-12-07') && props.Attendees.multi_select.length === 2 && !props.Status, props)
  check('page parent: title only', Object.keys(notionProperties(null, r)).join() === 'title')
  const each = linearIssues(r, 'each')
  check('Linear: one issue per open action item', each.length === 2 && each[0].title === 'Send the updated pricing deck' && each[0].dueDate === '2026-12-11' && each[1].description.includes('Owner: Lena'), each)
  check('Linear issues say which call they came from', each.every((i) => i.description.includes('Weekly sync with Lena')))
  const one = linearIssues(r, 'one')
  check('Linear: one issue with a checklist', one.length === 1 && (one[0].description.match(/- \[ \]/g) ?? []).length === 2, one)
  check('no action items: nothing per item', linearIssues({ ...r, summary: '## Summary\n- hi' }, 'each').length === 0)
  return failed()
}
