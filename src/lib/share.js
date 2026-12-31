// The result as text to send, and the way it is sent.

const LINK = 'https://balls.ihtfy.com';
const BALLS = ['🔴', '🟡', '🔵'];
const EMPTY = '⚫';
const TUBE_HEIGHT = 4;
const ROW = 8;
const MAX_ROWS = 3;

/** @typedef {import('./state/session.svelte.js').Result} Result */

/** @param {number} count @param {string} one */
const counted = (count, one) => `${String(count)} ${one}${count === 1 ? '' : 's'}`;

/** Three tubes, one per star: sorted when earned, empty when missed. @param {number} stars */
const tubes = (stars) =>
	Array.from({ length: TUBE_HEIGHT }, () =>
		BALLS.map((ball, i) => (i < stars ? ball : EMPTY)).join('')
	);

/** One ball per puzzle solved, as many as fit. @param {number} solved */
function solvedBalls(solved) {
	if (!solved) return [EMPTY];
	const balls = Array.from(
		{ length: Math.min(solved, ROW * MAX_ROWS) },
		(_, i) => BALLS[i % BALLS.length]
	);
	return Array.from({ length: Math.ceil(balls.length / ROW) }, (_, row) =>
		balls.slice(row * ROW, (row + 1) * ROW).join('')
	);
}

/** @param {Result} result @param {string} [locale] */
function heading({ mode, title, date }, locale) {
	if (mode === 'blitz') return 'Balls · Blitz';
	if (!date) return `Balls · ${title}`;
	// Noon, so the day is the same one in every time zone.
	const day = new Date(`${date}T12:00:00`);
	return `Balls Daily · ${day.toLocaleDateString(locale, { month: 'short', day: 'numeric' })}`;
}

/**
 * The result as text: a title, a picture of how it went, the facts, and the link. It names no
 * color, tube, or move of the board, so it gives no puzzle away.
 * @param {Result} result
 * @param {string} [locale] the player's own unless given
 */
export function shareText(result, locale) {
	const { mode, stars, moves, par, score, streak = 0, solved = 0 } = result;
	const blitz = mode === 'blitz';
	const facts = blitz
		? [counted(solved, 'puzzle'), `${score.toLocaleString(locale)} points`]
		: [`${String(stars)} of 3 stars`, `${counted(moves, 'move')} (par ${String(par)})`];
	if (streak >= 2) facts.push(`🔥 ${String(streak)}`);
	const picture = blitz ? solvedBalls(solved) : tubes(stars);
	return [heading(result, locale), ...picture, facts.join(' · '), LINK].join('\n');
}

/** A sheet the player closed, or a second tap while one is open. */
const CLOSED = ['AbortError', 'InvalidStateError'];

/**
 * Opens the share sheet with `text`.
 * @param {string} text
 * @returns {Promise<'shared' | 'closed' | 'failed'>}
 */
const openSheet = (text) =>
	navigator.share({ text }).then(
		() => 'shared',
		(/** @type {unknown} */ error) =>
			error instanceof DOMException && CLOSED.includes(error.name) ? 'closed' : 'failed'
	);

/**
 * @param {string} text
 * @returns {Promise<'copied' | 'failed'>}
 */
async function copy(text) {
	try {
		await navigator.clipboard.writeText(text);
		return 'copied';
	} catch {
		return 'failed';
	}
}

/**
 * Sends `text` with the share sheet on a touch device, and copies it anywhere else or when the
 * sheet fails.
 * @param {string} text
 */
export async function share(text) {
	const sheet = typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches;
	const outcome = sheet ? await openSheet(text) : 'failed';
	return outcome === 'failed' ? copy(text) : outcome;
}
