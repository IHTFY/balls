import { dayAfter } from './profile.js';

/** @typedef {import('./profile.js').Profile['daily']} Daily */

/**
 * Whether the daily streak still stands on `today`: no day since the last one counted went by
 * without its daily. The local date can also be before that day, after flying west across the
 * date line or after a wrong clock is corrected.
 * @param {Pick<Daily, 'last' | 'done'>} daily
 * @param {string} today
 */
export function streakAlive({ last, done }, today) {
	if (!last) return false;
	let day = last;
	while (day < today) {
		day = dayAfter(day);
		if (day < today && !done[day]) return false;
	}
	return true;
}

/**
 * Counts a daily finished for the first time. One from before the last day counted keeps the
 * streak but does not add to it, and the days after it build on it again.
 * @param {Daily} daily changed in place
 * @param {string} today
 */
export function countDaily(daily, today) {
	if (!streakAlive(daily, today)) daily.streak = 0;
	if (!daily.last || daily.last < today) daily.streak++;
	daily.last = today;
	daily.best = Math.max(daily.best, daily.streak);
}
