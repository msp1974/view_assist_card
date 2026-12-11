import type { VATimer, VATimerClass } from './types';

/** Statuses that represent a timer the user still cares about. */
const ACTIVE: ReadonlySet<string> = new Set(['running', 'snoozed', 'sounding']);

export const TIMER_ICONS: Record<VATimerClass, string> = {
  timer: 'mdi:timer-outline',
  alarm: 'mdi:alarm',
  reminder: 'mdi:bell-outline',
  command: 'mdi:timer-cog-outline',
};

export function timerExpiry(timer: VATimer): number {
  const value = timer.timer_info?.expires_at;
  const time = value ? Date.parse(value) : NaN;
  return Number.isNaN(time) ? Infinity : time;
}

/** Statuses listed by the timers layout: active ones plus expired (waiting to be dismissed). */
const LISTED: ReadonlySet<string> = new Set([...ACTIVE, 'expired']);

/** Going off now: VA sounds it (`sounding`) or it has expired and awaits dismissal. */
export const isRinging = (timer: VATimer): boolean =>
  timer.status === 'sounding' || timer.status === 'expired';

/** Ringing first, then soonest to expire. */
function sortTimers(timers: VATimer[]): VATimer[] {
  return timers.sort(
    (a, b) => Number(isRinging(b)) - Number(isRinging(a)) || timerExpiry(a) - timerExpiry(b),
  );
}

/** Every active timer (running, snoozed or sounding) with an expiry, in no particular order. */
export function activeTimers(timers: readonly VATimer[] | null | undefined): VATimer[] {
  return (timers ?? []).filter(
    (timer) => ACTIVE.has(timer.status) && timerExpiry(timer) !== Infinity,
  );
}

/**
 * The one timer the header pill shows: the interval timer due to expire first (a sounding one
 * has already expired, so it comes first), else the alarm or reminder due first.
 */
export function pillTimer(timers: readonly VATimer[] | null | undefined): VATimer | undefined {
  const active = activeTimers(timers);
  const interval = active.filter(isIntervalTimer);
  const soonest = (list: VATimer[]) =>
    list.reduce<VATimer | undefined>(
      (best, timer) => (!best || timerExpiry(timer) < timerExpiry(best) ? timer : best),
      undefined,
    );
  return soonest(interval) ?? soonest(active);
}

/** Every timer worth showing in a full list (including expired ones still to be dismissed). */
export function listedTimers(timers: readonly VATimer[] | null | undefined): VATimer[] {
  return sortTimers(
    (timers ?? []).filter((timer) => LISTED.has(timer.status) && timerExpiry(timer) !== Infinity),
  );
}

/** The timer's name, falling back to the request (as the stock VA timers view does). */
export function timerName(timer: VATimer): string | undefined {
  return (
    timer.name?.trim() ||
    (timer.timer_type === 'interval' ? timer.timer_info?.normalised_sentence?.trim() : undefined) ||
    undefined
  );
}

/** Interval timers count down; alarms and reminders show the time they go off. */
export function isCountdown(timer: VATimer): boolean {
  return timer.timer_class === 'timer' || timer.timer_class === 'command';
}

/**
 * Interval timers ("10 minutes") count down; time-based ones ("at 7am") show when they go off.
 * Uses VA's own `timer_type` (typed.py TimerType), falling back to the timer class.
 */
export function isIntervalTimer(timer: VATimer): boolean {
  if (timer.timer_type) return timer.timer_type === 'interval';
  if (timer.timer_info?.is_interval !== undefined) return !!timer.timer_info.is_interval;
  return isCountdown(timer);
}

/** `1:02:03`, `4:05`, `0:09` - never negative. */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return hours ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`;
}
