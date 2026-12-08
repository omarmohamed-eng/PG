import { describe, expect, it } from 'vitest';
import { parseDuration, parseEstimate, estimateVerdict } from '../src/lib/duration.js';

const cases: [string, number][] = [
  ['3H', 180], ['3.25H', 195], ['3,25H', 195], ['تلاتة وربع H', 195], ['ساعة ونص', 90], ['ستين دقيقة', 60], ['تسعين دقيقة', 90],
  ['2h ', 120], ['1h 30m', 90], ['1h30m', 90], ['90 min', 90], ['45m', 45], ['1 hour 15 minutes', 75], ['1:30', 90],
  ['ساعتين', 120], ['ساعتين وربع', 135], ['نص ساعة', 30], ['ربع ساعة', 15], ['ساعة الا ربع', 45], ['تلت ساعة', 20],
  ['٣ ساعات', 180], ['١٫٥ ساعة', 90], ['٢س ٣٠د', 150], ['2 ساعات و 15 دقيقة', 135], ['خمسة واربعين دقيقة', 45],
  ['3,5 h', 210], ['1.5 hours', 90], ['30 دقيقة', 30], ['ساعه', 60], ['ثلاث ساعات ونصف', 210], ['٢ ساعة و٣٠ دقيقة', 150],
  ['an hour', 60], ['1 hr 5 mins', 65], ['0.75h', 45],
];

describe('parseDuration', () => {
  it.each(cases)('%s -> %i minutes', (raw, minutes) => {
    const r = parseDuration(raw);
    expect(r.status).toBe('ok');
    expect(r.minutes).toBe(minutes);
    expect(r.raw).toBe(raw);
  });

  it('distinguishes blank, invalid and genuine zero', () => {
    expect(parseDuration(null).status).toBe('blank');
    expect(parseDuration('   ').status).toBe('blank');
    expect(parseDuration(undefined).status).toBe('blank');
    expect(parseDuration('a while').status).toBe('invalid');
    expect(parseDuration('-').status).toBe('invalid');
    expect(parseDuration('h').status).toBe('ok'); // bare unit means one hour
    expect(parseDuration('0')).toMatchObject({ status: 'zero', minutes: 0 });
    expect(parseDuration('0h 0m')).toMatchObject({ status: 'zero', minutes: 0 });
    expect(parseDuration('صفر دقيقة')).toMatchObject({ status: 'zero', minutes: 0 });
  });

  it('notes assumed units for bare numbers', () => {
    expect(parseDuration('2')).toMatchObject({ status: 'ok', minutes: 120 });
    expect(parseDuration('2').notes[0]).toMatch(/assumed hours/);
    expect(parseDuration('90')).toMatchObject({ status: 'ok', minutes: 90 });
    expect(parseDuration('90').notes[0]).toMatch(/assumed minutes/);
  });

  it('bare numbers follow the project setting (real data writes "10" for 10 minutes)', () => {
    expect(parseDuration('10', 'minutes')).toMatchObject({ status: 'ok', minutes: 10 });
    expect(parseDuration('2', 'hours')).toMatchObject({ status: 'ok', minutes: 120 });
    expect(parseDuration('10m', 'hours').minutes).toBe(10);
    expect(parseDuration('10', 'minutes').notes[0]).toMatch(/assumed minutes/);
  });

  it('reads the looser forms found in real data', () => {
    expect(parseDuration('around 30 mins')).toMatchObject({ status: 'ok', minutes: 30 });
    expect(parseDuration('~ 45 min')).toMatchObject({ status: 'ok', minutes: 45 });
    expect(parseDuration('حوالي 20 دقيقة')).toMatchObject({ status: 'ok', minutes: 20 });
    expect(parseDuration('2:23 Hours')).toMatchObject({ status: 'ok', minutes: 143 });
    expect(parseDuration('1:05 h')).toMatchObject({ status: 'ok', minutes: 65 });
    expect(parseDuration('3 days ').status).toBe('invalid'); // a working day has no agreed length: left for a person to fix
  });
  it('reads estimates the way people write them: a range uses its upper end, parts are added', () => {
    expect(parseEstimate('1 h')).toMatchObject({ status: 'ok', minutes: 60 });
    expect(parseEstimate('30 to 60 minutes')).toMatchObject({ status: 'ok', minutes: 60 });
    expect(parseEstimate('15 - 40 Mins')).toMatchObject({ status: 'ok', minutes: 40 });
    expect(parseEstimate('30-35 mins')).toMatchObject({ status: 'ok', minutes: 35 });
    expect(parseEstimate('15 mins + 5 mins testing + 3 mins approval wait')).toMatchObject({ status: 'ok', minutes: 23 });
    expect(parseEstimate('1 hour, 30 minutes')).toMatchObject({ status: 'ok', minutes: 90 });
    expect(parseEstimate('').status).toBe('blank');
    expect(parseEstimate('soon').status).toBe('invalid');
  });
  it('compares actual time with the estimate: up to a quarter over is fine, more needs approval', () => {
    expect(estimateVerdict(60, 60, 25)).toMatchObject({ state: 'within', overPct: 0 });
    expect(estimateVerdict(75, 60, 25)).toMatchObject({ state: 'slightly_over', overPct: 25 }); // 1 h done in 1 h 15: fine
    expect(estimateVerdict(76, 60, 25)).toMatchObject({ state: 'over', overPct: 27 });
    expect(estimateVerdict(25, 5, 25)).toMatchObject({ state: 'over', overPct: 400 });
    // a couple of minutes on a short task is noise, whatever the percentage: it must also be more than 5 minutes over
    expect(estimateVerdict(12, 10, 25)).toMatchObject({ state: 'slightly_over' });
    expect(estimateVerdict(8, 5, 25)).toMatchObject({ state: 'slightly_over', overPct: 60 });
    expect(estimateVerdict(15, 10, 25)).toMatchObject({ state: 'slightly_over' }); // exactly 5 minutes over
    expect(estimateVerdict(16, 10, 25)).toMatchObject({ state: 'over' });
    expect(estimateVerdict(8, 5, 25, 0)).toMatchObject({ state: 'over' }); // the grace is a setting
    expect(estimateVerdict(30, null, 25).state).toBe('no_estimate');
    expect(estimateVerdict(null, 60, 25).state).toBe('no_time');
  });
  it('preserves the raw value exactly, including whitespace', () => {
    expect(parseDuration('2h ').raw).toBe('2h ');
  });
});
