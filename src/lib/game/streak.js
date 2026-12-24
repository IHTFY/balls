import { isNextDay } from './profile.js';

/**
 * Whether a daily streak last built on `last` still stands on `today`. The local date can be
 * before `last` after flying west across the date line or after a wrong clock is corrected.
 * @param {string | null} last
 * @param {string} today
 */
export const streakAlive = (last, today) => !!last && (last >= today || isNextDay(last, today));

/**
 * Counts a daily finished for the first time. One from before the last day counted keeps the
 * streak but does not add to it.
 * @param {{ streak: number, best: number, last: string | null }} daily changed in place
 * @param {string} today
 */
export function countDaily(daily, today) {
	if (!streakAlive(daily.last, today)) daily.streak = 0;
	if (!daily.last || daily.last < today) {
		daily.streak++;
		daily.last = today;
	}
	daily.best = Math.max(daily.best, daily.streak);
}
