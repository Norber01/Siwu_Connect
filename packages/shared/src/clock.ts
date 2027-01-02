/**
 * Automatic match clock. Computed on every device from the stored times, so it keeps
 * counting without anyone pressing anything:
 *  - before kick-off: "scheduled"
 *  - first half: counts up from kick-off for half of the match length
 *  - half time: paused for the break, with a countdown to the second half
 *  - second half: counts on from half time to the full match length
 *  - then "ended" until a reporter confirms full time (status "finished")
 * Reporters can correct the clock when the real game differs from the plan:
 *  - kick-off: "Start now" or "Kick-off was at 17:05" (actualKickoffAt)
 *  - pause / resume (pausedAt): the clock stands still for everyone, then carries on
 *  - end the first half early or late (firstHalfEndAt), and add stoppage time (addedFirst / addedSecond, minutes)
 *  - a longer or shorter break (breakMinutes), or "Start 2nd half now" (secondHalfStartAt)
 */
export interface ClockFields {
  status: string;
  kickoffAt: Date;
  actualKickoffAt: Date | null;
  secondHalfStartAt: Date | null;
  durationMinutes: number;
  breakMinutes: number;
  /** Set when the referee ends the first half (early or after stoppage time). */
  firstHalfEndAt?: Date | null;
  /** Stoppage time added to each half, in minutes. */
  addedFirst?: number;
  addedSecond?: number;
  /** Set while the clock is paused: the clock shows this moment until it is resumed. */
  pausedAt?: Date | null;
}

export type ClockPhase = 'scheduled' | 'first' | 'break' | 'second' | 'ended' | 'finished' | 'postponed' | 'cancelled';

export interface Clock {
  phase: ClockPhase;
  /** Seconds played so far (excluding the break). */
  playedSeconds: number;
  /** Football-style minute, e.g. 32 for "32'". */
  minute: number | null;
  /** Seconds until the second half starts (only during the break). */
  breakRemaining: number | null;
  /** Short label: "32'", "HT", "FT", "Postponed"... */
  label: string;
  /** "31:45" style running clock while the match is being played. */
  display: string | null;
  /** The reporter has paused the clock. */
  paused: boolean;
}

export const DEFAULT_MATCH_MINUTES = 90;
export const DEFAULT_BREAK_MINUTES = 15;

const mmss = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

export function matchClock(m: ClockFields, now: Date = new Date()): Clock {
  const base = { playedSeconds: 0, minute: null, breakRemaining: null, display: null, paused: false };
  if (m.status === 'finished') return { ...base, phase: 'finished', label: 'FT', playedSeconds: m.durationMinutes * 60 };
  if (m.status === 'postponed') return { ...base, phase: 'postponed', label: 'Postponed' };
  if (m.status === 'cancelled') return { ...base, phase: 'cancelled', label: 'Cancelled' };

  // While paused, everyone sees the clock as it was at the pause.
  const paused = !!m.pausedAt;
  const t = (m.pausedAt ?? now).getTime();
  const halfSec = (m.durationMinutes * 60) / 2;
  const halfMin = Math.ceil(halfSec / 60);
  const start = (m.actualKickoffAt ?? m.kickoffAt).getTime();
  if (t < start) return { ...base, phase: 'scheduled', label: 'Upcoming' };

  const { firstEnd, secondStart } = clockTimes(m);
  // "45+2'" in stoppage time.
  const label = (minute: number, cap: number) => (minute > cap ? `${cap}+${minute - cap}'` : `${minute}'`);

  if (t < firstEnd) {
    const played = (t - start) / 1000;
    const minute = Math.floor(played / 60) + 1;
    return { phase: 'first', playedSeconds: played, minute, breakRemaining: null, label: label(minute, halfMin), display: mmss(played), paused };
  }
  if (t < secondStart) {
    return { phase: 'break', playedSeconds: halfSec, minute: null, breakRemaining: (secondStart - t) / 1000, label: 'HT', display: mmss(halfSec), paused };
  }
  const inSecond = (t - secondStart) / 1000;
  if (inSecond < halfSec + (m.addedSecond ?? 0) * 60) {
    const played = halfSec + inSecond;
    const minute = Math.floor(played / 60) + 1;
    return { phase: 'second', playedSeconds: played, minute, breakRemaining: null, label: label(minute, m.durationMinutes), display: mmss(played), paused };
  }
  return { ...base, phase: 'ended', playedSeconds: halfSec * 2, label: 'FT', display: mmss(halfSec * 2) };
}

/** When each part of the match starts and ends (milliseconds), from the stored times. */
export function clockTimes(m: ClockFields): { start: number; firstEnd: number; secondStart: number } {
  const halfSec = (m.durationMinutes * 60) / 2;
  const start = (m.actualKickoffAt ?? m.kickoffAt).getTime();
  const firstPlanned = start + (halfSec + (m.addedFirst ?? 0) * 60) * 1000;
  const firstEnd = m.firstHalfEndAt ? m.firstHalfEndAt.getTime() : Math.min(firstPlanned, m.secondHalfStartAt ? m.secondHalfStartAt.getTime() : Infinity);
  const secondStart = m.secondHalfStartAt ? m.secondHalfStartAt.getTime() : firstEnd + m.breakMinutes * 60_000;
  return { start, firstEnd, secondStart };
}

export const isPlaying = (c: Clock) => c.phase === 'first' || c.phase === 'break' || c.phase === 'second';
