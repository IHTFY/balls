// The result as text to send, and the way it is sent.

const LINK = 'https://balls.ihtfy.com';
// One emoji per palette color, in its order. Sky, pink, lime, teal, and indigo have no circle, so
// other round things stand in.
const BALLS = ['🔴', '🔵', '🟡', '🟢', '🟣', '🟠', '🌐', '🌸', '🥎', '🌍', '⚪', '🟤', '🧿', '⚫'];
// Skin emoji too new for older phones, and what to send instead.
const STAND_INS = new Map([['🫐', '🔵']]);
const ROW = 8;
const BLITZ_COLORS = 6;
// As many rows as fit one post.
const MAX_BLITZ_ROWS = 10;

/** @typedef {import('./state/session.svelte.js').Result} Result */

/** @param {number} count @param {string} one */
const counted = (count, one) => `${String(count)} ${one}${count === 1 ? '' : 's'}`;

/**
 * The finished board: a tube per color, in palette order, since the board's own order would hint at
 * the solution. More than one row of tubes splits in two, the larger half first.
 * @param {string[]} balls @param {number} height
 */
function tubes(balls, height) {
	const half = balls.length > ROW ? Math.ceil(balls.length / 2) : balls.length;
	return [balls.slice(0, half), balls.slice(half)]
		.filter((block) => block.length)
		.map((block) => Array.from({ length: height }, () => block.join('')).join('\n'))
		.join('\n\n');
}

/** One ball per puzzle solved, as many as fit. @param {string[]} colors @param {number} solved */
function solvedBalls(colors, solved) {
	const balls = Array.from(
		{ length: Math.min(solved, ROW * MAX_BLITZ_ROWS) },
		(_, i) => colors[i % BLITZ_COLORS]
	);
	return Array.from({ length: Math.ceil(balls.length / ROW) }, (_, row) =>
		balls.slice(row * ROW, (row + 1) * ROW).join('')
	).join('\n');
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
 * A Blitz run's picture, none when nothing was solved, and its facts.
 * @param {Result} result
 * @param {string[]} balls
 * @param {string} [locale]
 */
function blitzLines({ solved = 0, score }, balls, locale) {
	const facts = `${counted(solved, 'puzzle')} · ${score.toLocaleString(locale)} points`;
	return solved ? [solvedBalls(balls, solved), facts] : [facts];
}

/** A solved puzzle's picture and facts. @param {Result} result @param {string[]} balls */
function puzzleLines({ colors, capacity, stars, moves, par, streak = 0 }, balls) {
	const facts = `${'⭐'.repeat(stars)} ${counted(moves, 'move')} (par ${String(par)})`;
	return [
		tubes(balls.slice(0, colors), capacity),
		streak >= 2 ? `${facts} · 🔥 ${String(streak)}` : facts
	];
}

/**
 * The result as text: a title, the finished board, the facts, and the link. It names no tube or
 * move of the board, so it gives no puzzle away.
 * @param {Result} result
 * @param {string[]} [emoji] the player's ball skin, when it is made of emoji
 * @param {string} [locale] the player's own unless given
 */
export function shareText(result, emoji = BALLS, locale) {
	const balls = emoji.map((ball) => STAND_INS.get(ball) ?? ball);
	const lines =
		result.mode === 'blitz' ? blitzLines(result, balls, locale) : puzzleLines(result, balls);
	return [heading(result, locale), ...lines, LINK].join('\n');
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

/** @returns {((commandId: string) => boolean) | null} */
function execCopyCommand() {
	if (typeof document === 'undefined') return null;
	const body = /** @type {HTMLElement | null} */ (document.body);
	if (!body) return null;
	const cmd = /** @type {unknown} */ (Reflect.get(document, 'execCommand'));
	return typeof cmd === 'function' ? /** @type {(commandId: string) => boolean} */ (cmd) : null;
}

/**
 * Fallback copy using a temporary readonly textarea when the Clipboard API is unavailable or rejected.
 * @param {string} text
 * @returns {'copied' | 'failed'}
 */
function copyWithTextarea(text) {
	const exec = execCopyCommand();
	if (!exec) return 'failed';
	const prevFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
	const el = document.createElement('textarea');
	el.value = text;
	el.readOnly = true;
	el.style.cssText =
		'position:fixed;top:0;left:0;opacity:0;font-size:16px;-webkit-user-select:text;user-select:text';
	document.body.appendChild(el);
	try {
		el.focus({ preventScroll: true });
		el.select();
		el.setSelectionRange(0, text.length);
		return exec.call(document, 'copy') ? 'copied' : 'failed';
	} catch {
		return 'failed';
	} finally {
		el.remove();
		if (prevFocus) prevFocus.focus({ preventScroll: true });
	}
}

/**
 * @param {string} text
 * @returns {Promise<'copied' | 'failed'>}
 */
async function copy(text) {
	try {
		const clipboard = /** @type {Clipboard | undefined} */ (navigator.clipboard);
		if (typeof clipboard?.writeText === 'function') {
			await clipboard.writeText(text);
			return 'copied';
		}
	} catch {
		// Fall back to a temporary textarea when the Clipboard API is rejected or loses activation.
	}
	return copyWithTextarea(text);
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
