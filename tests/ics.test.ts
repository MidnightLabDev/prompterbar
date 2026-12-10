import { findJoinLink, occurrences, parseIcs, plainDescription } from '../src/main/icsCore'
import { suite } from './check'

const iso = (ms: number) => new Date(ms).toISOString().replace('.000', '')
const cal = (body: string) => `BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:test\r\nX-WR-CALNAME:me@example.com\r\n${body.trim().split('\n').map((l) => l.trim().replace(/^~/, ' ')).join('\r\n')}\r\nEND:VCALENDAR\r\n`

export default function run(): number {
  const { check, failed } = suite()
  const Y = Date.UTC(2026, 0, 1)
  const Y2 = Date.UTC(2028, 0, 1)

  // Weekly on Monday + Wednesday in New York; clocks go back on 1 Nov 2026.
  {
    const c = parseIcs(
      cal(`
      BEGIN:VEVENT
      UID:weekly-1
      DTSTART;TZID=America/New_York:20261026T090000
      DTEND;TZID=America/New_York:20261026T093000
      RRULE:FREQ=WEEKLY;BYDAY=MO,WE;COUNT=6
      EXDATE;TZID=America/New_York:20261104T090000
      SUMMARY:Standup
      LOCATION:https://us02web.zoom.us/j/123456789?pwd=abc
      ATTENDEE;CN="Ortiz, Lena";PARTSTAT=ACCEPTED:mailto:Lena@Northwind.com
      ATTENDEE;CN=me@example.com;PARTSTAT=ACCEPTED:mailto:me@example.com
      END:VEVENT`)
    )
    const occ = occurrences([c], Y, Y2)
    check('weekly COUNT=6 minus one EXDATE gives 5', occ.length === 5, occ.map((o) => iso(o.start)))
    check('before the clock change: 09:00 New York = 13:00 UTC', iso(occ[0].start) === '2026-10-26T13:00:00Z', iso(occ[0].start))
    check('Wednesday follows', iso(occ[1].start) === '2026-10-28T13:00:00Z', iso(occ[1].start))
    check('after the clock change: 09:00 New York = 14:00 UTC', iso(occ[2].start) === '2026-11-02T14:00:00Z', iso(occ[2].start))
    check('EXDATE skipped 4 Nov', !occ.some((o) => iso(o.start).startsWith('2026-11-04')))
    check('length kept (30 min)', occ.every((o) => o.end - o.start === 30 * 60000))
    check('quoted name with comma', occ[0].attendees[0]?.name === 'Ortiz, Lena' && occ[0].attendees[0]?.email === 'lena@northwind.com', occ[0].attendees)
    check('calendar owner left out of attendees', occ[0].attendees.length === 1)
    check('Zoom link from location', occ[0].join?.service === 'Zoom' && occ[0].join.url.includes('123456789'), occ[0].join)
  }

  // Moved and cancelled single occurrences (RECURRENCE-ID), all-day events skipped, folded lines.
  {
    const c = parseIcs(
      cal(`
      BEGIN:VEVENT
      UID:daily-1
      DTSTART:20261207T080000Z
      DTEND:20261207T081500Z
      RRULE:FREQ=DAILY;UNTIL=20261211T080000Z
      SUMMARY:Daily check
      DESCRIPTION:Line one\\nJoin: https://meet.google.com/abc-defg-hij\\, thanks
      END:VEVENT
      BEGIN:VEVENT
      UID:daily-1
      RECURRENCE-ID:20261208T080000Z
      DTSTART:20261208T100000Z
      DTEND:20261208T101500Z
      SUMMARY:Daily check (moved)
      END:VEVENT
      BEGIN:VEVENT
      UID:daily-1
      RECURRENCE-ID:20261209T080000Z
      DTSTART:20261209T080000Z
      DTEND:20261209T081500Z
      STATUS:CANCELLED
      SUMMARY:Daily check
      END:VEVENT
      BEGIN:VEVENT
      UID:allday
      DTSTART;VALUE=DATE:20261208
      DTEND;VALUE=DATE:20261209
      SUMMARY:Holiday
      END:VEVENT
      BEGIN:VEVENT
      UID:fold
      DTSTART:20261210T120000Z
      DURATION:PT1H30M
      SUMMARY:A very long title that is folded over
      ~ two lines
      END:VEVENT`)
    )
    const occ = occurrences([c], Y, Y2)
    const daily = occ.filter((o) => o.uid === 'daily-1')
    check('UNTIL is inclusive: 7, 8 (moved), 10, 11 Dec; 9 Dec cancelled', daily.map((o) => iso(o.start)).join(',') === '2026-12-07T08:00:00Z,2026-12-08T10:00:00Z,2026-12-10T08:00:00Z,2026-12-11T08:00:00Z', daily.map((o) => iso(o.start)))
    check('moved copy keeps its own title', daily[1].title === 'Daily check (moved)')
    check('all-day events are skipped', !occ.some((o) => o.uid === 'allday'))
    const fold = occ.find((o) => o.uid === 'fold')!
    check('folded line joined', fold.title === 'A very long title that is folded over two lines', fold.title)
    check('DURATION read', fold.end - fold.start === 90 * 60000)
    check('escaped text', daily[0].description === 'Line one\nJoin: https://meet.google.com/abc-defg-hij, thanks', daily[0].description)
    check('Meet link from description', daily[0].join?.url === 'https://meet.google.com/abc-defg-hij', daily[0].join)
  }

  // Monthly rules.
  {
    const c = parseIcs(
      cal(`
      BEGIN:VEVENT
      UID:m-2tu
      DTSTART;TZID=Europe/London:20260113T150000
      DTEND;TZID=Europe/London:20260113T160000
      RRULE:FREQ=MONTHLY;BYDAY=2TU;COUNT=4
      SUMMARY:Second Tuesday
      END:VEVENT
      BEGIN:VEVENT
      UID:m-lastfri
      DTSTART:20260130T090000Z
      DTEND:20260130T100000Z
      RRULE:FREQ=MONTHLY;BYDAY=-1FR;COUNT=3
      SUMMARY:Last Friday
      END:VEVENT
      BEGIN:VEVENT
      UID:m-31
      DTSTART:20260131T090000Z
      DTEND:20260131T093000Z
      RRULE:FREQ=MONTHLY;COUNT=3
      SUMMARY:The 31st
      END:VEVENT
      BEGIN:VEVENT
      UID:m-lastwd
      DTSTART:20260130T170000Z
      DTEND:20260130T173000Z
      RRULE:FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1;COUNT=3
      SUMMARY:Last working day
      END:VEVENT`)
    )
    const occ = occurrences([c], Y, Y2)
    const days = (uid: string) => occ.filter((o) => o.uid === uid).map((o) => iso(o.start))
    check('2nd Tuesday, London (15:00 GMT then 14:00 UTC in summer)', days('m-2tu').join(',') === '2026-01-13T15:00:00Z,2026-02-10T15:00:00Z,2026-03-10T15:00:00Z,2026-04-14T14:00:00Z', days('m-2tu'))
    check('last Friday', days('m-lastfri').join(',') === '2026-01-30T09:00:00Z,2026-02-27T09:00:00Z,2026-03-27T09:00:00Z', days('m-lastfri'))
    check('the 31st skips short months', days('m-31').join(',') === '2026-01-31T09:00:00Z,2026-03-31T09:00:00Z,2026-05-31T09:00:00Z', days('m-31'))
    check('BYSETPOS=-1 last working day', days('m-lastwd').join(',') === '2026-01-30T17:00:00Z,2026-02-27T17:00:00Z,2026-03-31T17:00:00Z', days('m-lastwd'))
  }

  // Every other week, week starting Sunday; yearly.
  {
    const c = parseIcs(
      cal(`
      BEGIN:VEVENT
      UID:biweekly
      DTSTART;TZID=Asia/Dubai:20261201T110000
      DTEND;TZID=Asia/Dubai:20261201T120000
      RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,TH;WKST=SU;UNTIL=20261231T235959Z
      SUMMARY:1:1
      END:VEVENT
      BEGIN:VEVENT
      UID:yearly
      DTSTART:20250610T080000Z
      DTEND:20250610T090000Z
      RRULE:FREQ=YEARLY
      SUMMARY:Review
      END:VEVENT`)
    )
    const occ = occurrences([c], Y, Y2)
    const days = (uid: string) => occ.filter((o) => o.uid === uid).map((o) => iso(o.start))
    check('every 2 weeks on Tue + Thu (Dubai 11:00 = 07:00 UTC)', days('biweekly').join(',') === '2026-12-01T07:00:00Z,2026-12-03T07:00:00Z,2026-12-15T07:00:00Z,2026-12-17T07:00:00Z,2026-12-29T07:00:00Z,2026-12-31T07:00:00Z', days('biweekly'))
    check('yearly from an earlier year', days('yearly').join(',') === '2026-06-10T08:00:00Z,2027-06-10T08:00:00Z', days('yearly'))
  }

  // Outlook: Windows zone name, and a custom zone defined only by VTIMEZONE; Teams link in an X- property.
  {
    const c = parseIcs(
      cal(`
      BEGIN:VTIMEZONE
      TZID:Customized Time Zone
      BEGIN:STANDARD
      DTSTART:16010101T030000
      TZOFFSETFROM:+0200
      TZOFFSETTO:+0100
      RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=10
      END:STANDARD
      BEGIN:DAYLIGHT
      DTSTART:16010101T020000
      TZOFFSETFROM:+0100
      TZOFFSETTO:+0200
      RRULE:FREQ=YEARLY;INTERVAL=1;BYDAY=-1SU;BYMONTH=3
      END:DAYLIGHT
      END:VTIMEZONE
      BEGIN:VEVENT
      UID:outlook-1
      DTSTART;TZID=Arabian Standard Time:20261215T140000
      DTEND;TZID=Arabian Standard Time:20261215T150000
      SUMMARY:Budget review
      X-MICROSOFT-SKYPETEAMSMEETINGURL:https://teams.microsoft.com/l/meetup-join/19%3ameeting_abc%40thread.v2/0?context=%7b%7d
      ORGANIZER;CN=Omar Haddad:mailto:omar@contoso.com
      ATTENDEE;CN=Room 4;CUTYPE=RESOURCE:mailto:room4@contoso.com
      END:VEVENT
      BEGIN:VEVENT
      UID:custom-summer
      DTSTART;TZID=Customized Time Zone:20260715T100000
      DTEND;TZID=Customized Time Zone:20260715T110000
      SUMMARY:Summer
      END:VEVENT
      BEGIN:VEVENT
      UID:custom-winter
      DTSTART;TZID=Customized Time Zone:20261215T100000
      DTEND;TZID=Customized Time Zone:20261215T110000
      SUMMARY:Winter
      END:VEVENT
      BEGIN:VEVENT
      UID:declined
      DTSTART:20261216T100000Z
      DTEND:20261216T110000Z
      SUMMARY:Declined one
      ATTENDEE;PARTSTAT=DECLINED:mailto:me@example.com
      END:VEVENT`)
    )
    const occ = occurrences([c], Y, Y2)
    const one = (uid: string) => occ.find((o) => o.uid === uid)
    check('Windows zone "Arabian Standard Time" = Dubai (14:00 = 10:00 UTC)', iso(one('outlook-1')!.start) === '2026-12-15T10:00:00Z', one('outlook-1') && iso(one('outlook-1')!.start))
    check('Teams link from X-MICROSOFT property', one('outlook-1')?.join?.service === 'Teams', one('outlook-1')?.join)
    check('organizer kept, room left out', one('outlook-1')?.attendees.map((a) => a.name).join(',') === 'Omar Haddad', one('outlook-1')?.attendees)
    check('VTIMEZONE summer offset +2', iso(one('custom-summer')!.start) === '2026-07-15T08:00:00Z', iso(one('custom-summer')!.start))
    check('VTIMEZONE winter offset +1', iso(one('custom-winter')!.start) === '2026-12-15T09:00:00Z', iso(one('custom-winter')!.start))
    check('events the owner declined are left out', !one('declined'))
  }

  // Window filtering and other bits.
  {
    const c = parseIcs(cal(`
      BEGIN:VEVENT
      UID:old-daily
      DTSTART;TZID=Europe/Berlin:20200101T093000
      DTEND;TZID=Europe/Berlin:20200101T094500
      RRULE:FREQ=DAILY
      SUMMARY:Old daily
      END:VEVENT`))
    const from = Date.UTC(2026, 11, 10, 0, 0)
    const occ = occurrences([c], from, from + 3 * 86400000)
    check('long-running daily event: only the 3 in the window', occ.length === 3 && iso(occ[0].start) === '2026-12-10T08:30:00Z', occ.map((o) => iso(o.start)))
  }
  check('Webex link', findJoinLink('Join at https://acme.webex.com/acme/j.php?MTID=m123 now')?.service === 'Webex')
  check('no link', findJoinLink('Room 4, second floor') === undefined)
  check('HTML description to text', plainDescription('<p>Agenda:<br>1. Pricing</p><b>Bring</b> numbers&nbsp;please') === 'Agenda:\n1. Pricing\nBring numbers please', plainDescription('<p>Agenda:<br>1. Pricing</p><b>Bring</b> numbers&nbsp;please'))
  return failed()
}
