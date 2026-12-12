// What each AI button asks for. No Electron imports, so the tests can check the prompts.
import { langForPrompt, langLine, lengthLine, recapLanguage, writingNotes, type LangChoice } from '../shared/languages'

export interface AiJob {
  task: 'write' | 'translate' | 'rewrite' | 'recap' | 'brief' | 'talking'
  input: string
  tone?: string // conversational | professional | energetic | calm | persuasive
  minutes?: number // target spoken length
  language?: string // write/translate/rewrite: a script language id, 'same' or 'other'; recap/brief/talking: a Whisper code or 'auto'
  variant?: string // regional variant, e.g. 'gulf' for Arabic or 'br' for Portuguese
  other?: string // the language typed in when language is 'other'
  dialect?: string // older versions: Arabic dialect name
}

// Older windows sent language: 'English' | 'Arabic' and a dialect name.
const OLD_DIALECT: Record<string, string> = { 'Modern Standard': 'msa', Gulf: 'gulf', Levantine: 'levantine', Egyptian: 'egyptian' }
export function choiceOf(job: AiJob): LangChoice {
  if (job.language === 'English') return { lang: 'en' }
  if (job.language === 'Arabic') return { lang: 'ar', variant: OLD_DIALECT[job.dialect ?? ''] ?? 'msa' }
  return { lang: job.language || 'same', variant: job.variant, other: job.other }
}

const RULES = `You write scripts that a person reads aloud from a teleprompter on a video call or recording.
Rules for every script:
- Output only the script text. No preamble, no notes, no markdown except the section lines below.
- Short sentences that are easy to say in one breath. Plain spoken words, no jargon unless the notes use it.
- No bullet points, tables, emojis, stage directions or bracketed notes.
- Write numbers, symbols and abbreviations the way they are said aloud.
- Split the script into a few sections. Start each section with its own line beginning with "# " and a 1 to 4 word title. The speaker uses these to jump around.
- Leave a blank line between paragraphs.`

// Call recap: summary, decisions and action items from a transcript, in the transcript's language.
const RECAP_RULES = `You turn call transcripts into short, useful recaps.
Rules:
- Use only what is in the transcript. Never invent names, dates, numbers or decisions.
- Lines are labelled "You" (the person who recorded the call), "Them" or "Speaker 1", "Speaker 2"… (other people on the call), or with a person's name when known. Use real names only if they are in the labels or people say them.
- The transcript was made by speech recognition, so fix obvious mishearings silently, but do not guess at unclear parts.
- Output Markdown with exactly these three sections, in this order:
## Summary
3 to 6 short bullet points covering what the call was about and what matters.
## Decisions
One bullet per decision that was clearly agreed. If there were none, write one bullet saying so.
## Action items
One checkbox line per task: "- [ ] Task — Owner: name — Due: date". Leave out Owner or Due when the transcript does not say them. If there were none, write one bullet saying so.
- No preamble and nothing after the last section.`

// "Where we left off": a short brief before the next call with one person.
const BRIEF_RULES = `You help someone get ready for their next call with a person they talk to regularly.
You get their notes about the person, open action items and summaries or transcripts of their most recent calls.
Rules:
- Use only what is given. Never invent facts, names, dates or promises.
- "I" / "You" in the input is the user; "Them" is the other side.
- Be short: the user reads this in the minute before the call.
- Output Markdown with exactly these sections:
## Where we left off
2 to 4 bullets: what the last call(s) were about and where things stand now.
## Open items
Bullets for what the user still owes them and what they still owe the user, overdue first. If none, one bullet saying so.
## Bring up next
2 or 3 bullets: questions or topics worth raising, based only on the input.
- No preamble and nothing after the last section.`

// Talking points for a meeting on your calendar, from the invite and what you know about the people on it.
const TALKING_RULES = `You help someone prepare for a meeting that starts soon.
You get the calendar invite (title, time, people, description) and, for people they have notes on, open action items and summaries of recent calls.
Rules:
- Use only what is given. Never invent facts, names, dates or promises.
- "I" / "You" in the input is the user; "They" / "Them" is the other side.
- Be short: the user reads this in the minute before the meeting.
- Output Markdown with exactly these sections:
## Goal
One or two bullets: what this meeting is likely for, based on the invite and past calls. If unclear, say so.
## Talking points
3 to 6 bullets: what to raise, follow up on, or decide.
## Open items
What the user owes these people and what they owe the user, overdue first. If none, one bullet saying so.
## Questions to ask
2 or 3 bullets.
- No preamble and nothing after the last section.`

export function build(job: AiJob): { system: string; user: string } {
  if (job.task === 'brief') {
    return {
      system: BRIEF_RULES,
      user: `Write the brief in ${recapLanguage(job.language)}, including the section headings.${job.tone === 'mixed' ? ' The calls switch between languages; use the language of the most recent call.' : ''}

${job.input}`
    }
  }
  if (job.task === 'talking') {
    return { system: TALKING_RULES, user: `Write the talking points in ${recapLanguage(job.language)}, including the section headings.

${job.input}` }
  }
  if (job.task === 'recap') {
    return {
      system: RECAP_RULES,
      user: `Write the recap in ${recapLanguage(job.language)}, including the section headings.

Transcript:
"""
${job.input}
"""`
    }
  }
  if (job.task === 'write') {
    const choice = choiceOf(job)
    return {
      system: RULES,
      user: `Turn these notes into a teleprompter script.
Tone: ${job.tone ?? 'conversational'}.
Length: ${lengthLine(job.minutes ?? 1, choice)}.
${langLine(choice)}
Keep every fact, name and number from the notes. Do not invent facts.

Notes:
"""
${job.input}
"""`
    }
  }
  if (job.task === 'translate') {
    const choice = choiceOf(job)
    const target = langForPrompt(choice) || 'English'
    const notes = writingNotes(choice)
    return {
      system: `You translate teleprompter scripts so they sound natural when spoken aloud, not like a word-for-word translation. Work out the source language yourself; the script may mix languages. Output only the translated script. Keep every line that starts with "#" as a section title, translated, with "# " still at the very start of the line. Keep the paragraph breaks. Keep names, brands and numbers correct.`,
      user: `Translate this script into ${target}.${notes ? ' ' + notes : ''}

"""
${job.input}
"""`
    }
  }
  return {
    system: RULES,
    user: `Rewrite this script so it is easy and natural to read aloud. Keep the meaning, facts and roughly the same length.
Tone: ${job.tone ?? 'keep the current tone'}.
${langLine(choiceOf(job))}
Keep existing "#" section lines; add them if there are none.

"""
${job.input}
"""`
  }
}

