import { dayAfter, dayBefore } from './profile.js';

/** @typedef {import('./profile.js').Profile['daily']} Daily */

/**
 * Whether every calendar day strictly between `last` and `today` is in `done`.
 * @param {string} last
 * @param {Daily['done']} done
 * @param {string} today
 */
function unbrokenSince(last, done, today) {
	if (last >= today) return true;
	for (let day = dayAfter(last); day !== today; day = dayAfter(day)) if (!done[day]) return false;
	return true;
}

/**
 * The daily streak as it stands on `today`. It is whole until a day since the last daily finished
 * goes by without its own. Dailies finished on earlier dates can leave such a day behind a streak
 * that still runs up to now, so what counts then is the days in a row finished up to today, or up
 * to yesterday while today's daily is open. The local date can also be before `last`, after flying
 * east across the date line or after a wrong clock is corrected.
 * @param {Pick<Daily, 'last' | 'done' | 'streak'>} daily
 * @param {string} today
 */
export function streakOn({ last, done, streak }, today) {
	if (!last) return 0;
	if (unbrokenSince(last, done, today)) return streak;
	let day = done[today] ? today : dayBefore(today);
	let days = 0;
	while (days < streak && done[day]) {
		days++;
		day = dayBefore(day);
	}
	return days;
}

/**
 * Counts a daily finished for the first time. One from before the last day counted keeps the
 * streak but does not add to it, and the days after it build on it again.
 * @param {Daily} daily changed in place
 * @param {string} today
 */
export function countDaily(daily, today) {
	daily.streak = streakOn(daily, today);
	if (!daily.streak || !daily.last || daily.last < today) daily.streak++;
	daily.last = today;
	daily.best = Math.max(daily.best, daily.streak);
}
