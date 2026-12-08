import { describe, expect, it } from 'vitest';
import { parseDatedWorkLog, parseTimeRanges, parseWorkLog, pausesFromEvents, rangesTotalMinutes, statedDay } from '../src/lib/time-ranges.js';

const mins = (t: string) => parseTimeRanges(t).map((r) => [r.start, r.end]);
const hm = (h: number, m = 0) => h * 60 + m;

describe('parseTimeRanges (comments)', () => {
  it('reads Arabic from–to ranges, several in one comment', () => {
    expect(mins('اشتغلت من الساعة 10:03 ل 10:20 ومن الساعة 10:30 للساعة 11:00')).toEqual([[hm(10, 3), hm(10, 20)], [hm(10, 30), hm(11)]]);
    expect(rangesTotalMinutes(parseTimeRanges('من 10:03 لـ 10:20 ومن 10:30 لحد 11:00'))).toBe(47);
    expect(mins('من ١٠:٠٥ إلى ١٠:٤٠')).toEqual([[hm(10, 5), hm(10, 40)]]);
    expect(mins('من 2 ل 3:30 م')).toEqual([[hm(14), hm(15, 30)]]);
    expect(mins('من 9 الصبح ل 11 الصبح')).toEqual([[hm(9), hm(11)]]);
  });
  it('reads English forms', () => {
    expect(mins('worked from 2 pm to 3:30 pm, then 4:00-4:45')).toEqual([[hm(14), hm(15, 30)], [hm(16), hm(16, 45)]]);
    expect(mins('10:30 - 11:15')).toEqual([[hm(10, 30), hm(11, 15)]]);
    expect(mins('11:30 to 1:00 pm')).toEqual([[hm(11, 30), hm(13)]]);
    expect(mins('9:00 am – 12:15 pm')).toEqual([[hm(9), hm(12, 15)]]);
  });
  it('assumes working hours when AM/PM is missing', () => {
    expect(mins('1:27 - 3:35')).toEqual([[hm(13, 27), hm(15, 35)]]);
    expect(mins('11:40 - 1:10')).toEqual([[hm(11, 40), hm(13, 10)]]);
    expect(mins('from 10 to 11')).toEqual([[hm(10), hm(11)]]);
  });
  it('does not mistake counts, dates or plain numbers for work time', () => {
    for (const t of ['done 5-10 items', '29-11-2026', '2026-11-29', 'خلصت 3 - 4 تاسكات', 'version 1.2 - 1.5 ok?', 'call 0100-200', 'no times here', '']) expect(mins(t)).toEqual([]);
    expect(mins('25:00 - 26:00')).toEqual([]);
  });
  it('counts overlapping minutes once', () => {
    expect(rangesTotalMinutes(parseTimeRanges('10:00-11:00 and 10:30-11:30'))).toBe(90);
  });
});

describe('parseWorkLog: work ranges, pauses and stop/back notes (wording taken from real comments)', () => {
  const log = (t: string) => { const l = parseWorkLog(t); return { work: l.work.map((r) => [r.start, r.end]), pauses: l.pauses.map((r) => [r.start, r.end]), maybe: l.maybe.map((r) => [r.start, r.end]), events: l.events.map((e) => [e.type, e.at]) }; };
  it('a plain range is work', () => {
    expect(log('12:40 to 1:20 [prepare sheet]')).toEqual({ work: [[hm(12, 40), hm(13, 20)]], pauses: [], maybe: [], events: [] });
    expect(log('From 10:59 to 11:10, I completed the campaign and sent a test.').work).toEqual([[hm(10, 59), hm(11, 10)]]);
    expect(log('8-10:15 (had to stop to write wa copy)').work).toEqual([[hm(8), hm(10, 15)]]);
  });
  it('a range described as a pause or break is time away, never work', () => {
    expect(log('pending from 12:15 PM to 1:00 PM for Meeting')).toEqual({ work: [], pauses: [[hm(12, 15), hm(13)]], maybe: [], events: [] });
    expect(log('Paused this task for meeting with Marwa 9:36 AM until 11:00 AM').pauses).toEqual([[hm(9, 36), hm(11)]]);
    expect(log('I took a break from 12:21 till 12:57').pauses).toEqual([[hm(12, 21), hm(12, 57)]]);
    expect(log('وقفت من 12:15 لـ 12:45 عشان ميتنج').pauses).toEqual([[hm(12, 15), hm(12, 45)]]);
    expect(log('بريك من 1:00 ل 1:30').pauses).toEqual([[hm(13), hm(13, 30)]]);
  });
  it('meetings and waiting are set aside as ambiguous: counted by some people, not by others', () => {
    expect(log('I was in a meeting with Marwa from 12:15 PM to 12:45 PM.')).toMatchObject({ work: [], pauses: [], maybe: [[hm(12, 15), hm(12, 45)]] });
    expect(log('From 10:25 to 1:15, I waited for the content to be updated and approved.').maybe).toEqual([[hm(10, 25), hm(13, 15)]]);
    expect(log('Meeting with omar:9:00-9:10\nCalibration sheet : 9:10 -9:49')).toMatchObject({ maybe: [[hm(9), hm(9, 10)]], work: [[hm(9, 10), hm(9, 49)]] });
  });
  it('tolerates the typing slips found in real comments', () => {
    expect(log('12:00 AM to 12:41 PM\n1:12 to 2:06 PM').work).toEqual([[hm(12), hm(12, 41)], [hm(13, 12), hm(14, 6)]]); // one wrong AM/PM
    expect(log('Review Yammak adhocs: 8:50 -  9;00 , 9:50 - 10:17').work).toEqual([[hm(8, 50), hm(9)], [hm(9, 50), hm(10, 17)]]);
    expect(log('Sent text Wa to mohab 9:07- 910').work).toEqual([[hm(9, 7), hm(9, 10)]]);
    expect(log('Review AIVI adhocs: 11:55-12:15,1235-12:46').work).toEqual([[hm(11, 55), hm(12, 15)], [hm(12, 35), hm(12, 46)]]);
    // bare hours are accepted at the start of a line when the comment is clearly a time log
    expect(log('8-9 \n9-9:15 meeting\n9:15-10')).toMatchObject({ work: [[hm(8), hm(9)], [hm(9, 15), hm(10)]], maybe: [[hm(9), hm(9, 15)]] });
    expect(log('3-4 tasks done').work).toEqual([]);
    expect(log('9 am to 5 pm').work).toEqual([[hm(9), hm(17)]]); // a real 8 hour span is left alone
  });
  it('reads "stopped at" / "back at" notes', () => {
    expect(log('stopped at 9:10 because i had a meeting with Marwa').events).toEqual([['stop', hm(9, 10)]]);
    expect(log('stop at 10:00 for noorcom meeting').events).toEqual([['stop', hm(10)]]);
    expect(log('Stopped at 1:08 PM for the Raha meeting').events).toEqual([['stop', hm(13, 8)]]);
    expect(log('stopped 3:11 meeting with zainab').events).toEqual([['stop', hm(15, 11)]]);
    expect(log('back 9:40').events).toEqual([['back', hm(9, 40)]]);
    expect(log('back at 11:15 am').events).toEqual([['back', hm(11, 15)]]);
    expect(log('Back at 10:55 AM to work on an additional design').events).toEqual([['back', hm(10, 55)]]);
    expect(log('start at 1:30 pm\nstopped at 2:30 taking request from another account  ends at 3:00\nback at 3:00\nends at 3:35').events).toEqual([['stop', hm(14, 30)], ['back', hm(15)]]);
    expect(log('وقفت الساعة 3:10 عشان ميتنج').events).toEqual([['stop', hm(15, 10)]]);
    expect(log('رجعت 3:25').events).toEqual([['back', hm(15, 25)]]);
    expect(log('back in 5 minutes, stopped 3 times').events).toEqual([]);
  });
  it('pairs each stop with the next back; a stop with no back is left open', () => {
    const ev = (t: string) => parseWorkLog(t).events;
    expect(pausesFromEvents([...ev('stop at 10:00'), ...ev('back at 10:16'), ...ev('back at 10:15')])).toEqual([{ start: hm(10), end: hm(10, 15) }]);
    expect(pausesFromEvents([...ev('stopped at 9:10'), ...ev('back 9:40'), ...ev('stopped at 11:00'), ...ev('back at 11:15 am')])).toEqual([{ start: hm(9, 10), end: hm(9, 40) }, { start: hm(11), end: hm(11, 15) }]);
    expect(pausesFromEvents(ev('stopped at 12:15'))).toEqual([]);
    expect(pausesFromEvents(ev('back at 10:55'))).toEqual([]);
  });
});

describe('the day a comment is about', () => {
  const sent = '2026-12-08'; // a Tuesday
  it('reads the ways a day is written', () => {
    for (const [text, day] of [['7/12 من 9 ل 10', '2026-12-07'], ['30/11', '2026-11-30'], ['2026-12-05', '2026-12-05'], ['7 Dec 9:00-10:00', '2026-12-07'], ['Dec 6th', '2026-12-06'],
      ['7 ديسمبر', '2026-12-07'], ['ديسمبر 6', '2026-12-06'], ['امبارح من 2 ل 3', '2026-12-07'], ['yesterday 9-10', '2026-12-07'], ['أمس', '2026-12-07'], ['الأحد من 10 ل 11', '2026-12-06'],
      ['Sunday', '2026-12-06'], ['الخميس', '2026-12-03'], ['النهاردة', '2026-12-08'], ['today', '2026-12-08'], ['12/7', '2026-12-07']] as const) expect([text, statedDay(text, sent)]).toEqual([text, day]);
  });
  it('ignores numbers that are not a day, days still ahead, and words that only look like a day', () => {
    for (const text of ['9/12', '1/2 hour', '6-12', 'https://mail.google.com/mail/u/0/#inbox', 'واحد', 'تلات ساعات', 'اربع ساعات', 'اتنين', 'I may 5', 'decided 5', '1/10'])
      expect([text, statedDay(text, sent)]).toEqual([text, null]);
  });
  it('a day applies to its line and the lines after it, up to the next day named', () => {
    const parts = parseDatedWorkLog('امبارح:\n9:00 - 10:00\n11-12\nالنهارده\n1:00-2:00 pm\n7/12 3:00-3:30', sent);
    expect(parts.map((p) => [p.date, p.stated, rangesTotalMinutes(p.log.work)])).toEqual([['2026-12-07', true, 150], ['2026-12-08', false, 60]]);
    expect(parseDatedWorkLog('9:05 AM-9:38 there is an issue', sent).map((p) => [p.date, p.stated])).toEqual([['2026-12-08', false]]);
  });
});
