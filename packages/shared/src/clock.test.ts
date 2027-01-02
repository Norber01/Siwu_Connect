import { describe, expect, it } from 'vitest';
import { matchClock } from './clock';

const ko = new Date('2026-12-05T15:00:00Z');
const m = (extra: Partial<Parameters<typeof matchClock>[0]> = {}) => ({
  status: 'scheduled',
  kickoffAt: ko,
  actualKickoffAt: null,
  secondHalfStartAt: null,
  durationMinutes: 90,
  breakMinutes: 5,
  ...extra,
});
const at = (min: number, sec = 0) => new Date(ko.getTime() + min * 60_000 + sec * 1000);

describe('matchClock', () => {
  it('counts automatically through a 90-minute match with a 5-minute break', () => {
    expect(matchClock(m(), at(-10)).phase).toBe('scheduled');
    expect(matchClock(m(), at(0, 30))).toMatchObject({ phase: 'first', minute: 1, label: "1'", display: '0:30' });
    expect(matchClock(m(), at(31, 45))).toMatchObject({ phase: 'first', minute: 32, display: '31:45' });
    // Half time: paused at 45:00 with a countdown.
    const ht = matchClock(m(), at(47));
    expect(ht).toMatchObject({ phase: 'break', label: 'HT', display: '45:00' });
    expect(ht.breakRemaining).toBe(180);
    // Second half resumes from 45 after the 5-minute break.
    expect(matchClock(m(), at(50, 30))).toMatchObject({ phase: 'second', minute: 46, display: '45:30' });
    expect(matchClock(m(), at(94))).toMatchObject({ phase: 'second', minute: 90 });
    expect(matchClock(m(), at(96))).toMatchObject({ phase: 'ended', label: 'FT' });
  });

  it('follows the reporter when kick-off is late or the break is changed', () => {
    const late = m({ actualKickoffAt: at(10) });
    expect(matchClock(late, at(5)).phase).toBe('scheduled');
    expect(matchClock(late, at(20))).toMatchObject({ phase: 'first', display: '10:00' });
    // Second half started early, at 40 minutes after kick-off.
    const early = m({ secondHalfStartAt: at(40) });
    expect(matchClock(early, at(41))).toMatchObject({ phase: 'second', display: '46:00', minute: 47 });
  });

  it('respects a confirmed result or postponement', () => {
    expect(matchClock(m({ status: 'finished' }), at(30)).label).toBe('FT');
    expect(matchClock(m({ status: 'postponed' }), at(30)).label).toBe('Postponed');
  });

  it('supports shorter games', () => {
    const short = m({ durationMinutes: 60, breakMinutes: 10 });
    expect(matchClock(short, at(31)).phase).toBe('break');
    expect(matchClock(short, at(41))).toMatchObject({ phase: 'second', minute: 32 });
  });

  it('shows stoppage time and lets the referee end the first half early or late', () => {
    // 2 minutes added to the first half: it runs to 47:00 and shows 45+2'.
    const added = m({ addedFirst: 2 });
    expect(matchClock(added, at(46, 10))).toMatchObject({ phase: 'first', label: "45+2'", display: '46:10' });
    expect(matchClock(added, at(47, 30)).phase).toBe('break');
    // The break starts when the first half really ended, so the second half moves too.
    expect(matchClock(added, at(52, 30))).toMatchObject({ phase: 'second', minute: 46 });
    // First half ended early at 40 minutes: the break runs from then.
    const early = m({ firstHalfEndAt: at(40) });
    expect(matchClock(early, at(41))).toMatchObject({ phase: 'break', label: 'HT' });
    expect(matchClock(early, at(45, 30)).phase).toBe('second');
    // First half ended late at 48 minutes (beyond 45): it kept counting until then.
    const late = m({ firstHalfEndAt: at(48) });
    expect(matchClock(late, at(47))).toMatchObject({ phase: 'first', label: "45+3'" });
    expect(matchClock(late, at(49)).phase).toBe('break');
    // Stoppage time in the second half: 90+4'.
    expect(matchClock(m({ addedSecond: 5 }), at(98))).toMatchObject({ phase: 'second', label: "90+4'" });
    expect(matchClock(m({ addedSecond: 5 }), at(101)).phase).toBe('ended');
  });

  it('a longer break moves the second half', () => {
    expect(matchClock(m({ breakMinutes: 15 }), at(55)).phase).toBe('break');
    expect(matchClock(m({ breakMinutes: 15 }), at(61)).phase).toBe('second');
  });

  it('stands still while paused', () => {
    const p = m({ pausedAt: at(20) });
    expect(matchClock(p, at(20))).toMatchObject({ phase: 'first', display: '20:00', paused: true });
    expect(matchClock(p, at(35))).toMatchObject({ phase: 'first', display: '20:00', paused: true });
  });
});
