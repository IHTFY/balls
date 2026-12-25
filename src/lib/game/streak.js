import { dayAfter, dayBefore } from './profile.js';

/** @typedef {import('./profile.js').Profile['daily']} Daily */

/**
 * Whether every calendar day strictly between `last` and `today` is in `done`.
 * @param {string} last
 * @param {Daily['done']} done
 * @param {string} today
 */
function unbrokenSince(last, done, today) {
	let day = last;
	while (day < today) {
		day = dayAfter(day);
		if (day < today && !done[day]) return false;
	}
	return true;
}

/**
 * Whether `done` holds at least `needed` consecutive completed days ending on `end`.
 * @param {Daily['done']} done
 * @param {string} end
 * @param {number} needed
 */
function hasRunEndingAt(done, end, needed) {
	let day = end;
	for (let count = 0; count < needed; count++) {
		if (!done[day]) return false;
		day = dayBefore(day);
	}
	return true;
}

/**
 * Whether the daily streak still stands on `today`: no day since the last one counted went by
 * without its daily, or the saved streak is backed by consecutive completed dailies through today
 * or yesterday (when an earlier-date finish moved `last` behind an unplayed gap). The local date
 * can also be before `last`, after flying west across the date line or after a wrong clock is
 * corrected.
 * @param {Pick<Daily, 'last' | 'done'> & { streak?: number }} daily
 * @param {string} today
 */
export function streakAlive({ last, done, streak = 0 }, today) {
	if (!last) return false;
	if (unbrokenSince(last, done, today)) return true;
	return streak > 1 && hasRunEndingAt(done, done[today] ? today : dayBefore(today), streak);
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
