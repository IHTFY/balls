import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SKINS, skinById } from '../src/lib/game/cosmetics.js';
import { MAX_COLORS } from '../src/lib/game/levels.js';
import { share, shareText } from '../src/lib/share.js';

const rank = { level: 1, title: 'Rookie', progress: 0, toNext: 1 };

/** @typedef {import('../src/lib/state/session.svelte.js').Result} Result */

/** @type {Result} */
const base = {
	mode: 'level',
	title: 'Level 12',
	colors: 5,
	capacity: 4,
	stars: 2,
	previousStars: 0,
	moves: 41,
	par: 32,
	seconds: 95,
	lines: [],
	score: 1200,
	coins: 50,
	newBest: true,
	rankBefore: rank,
	rankAfter: rank,
	trophies: [],
	ended: 1
};

/** @param {Partial<Result>} [change] @returns {Result} */
const daily = (change) => ({
	...base,
	mode: 'daily',
	title: 'Daily Challenge',
	colors: 7,
	date: '2026-12-31',
	streak: 6,
	...change
});
/** @param {Result} result @param {string} [skin] */
const text = (result, skin = 'glossy') => shareText(result, skinById(skin).emoji, 'en-US');
/** @param {Partial<Result>} change @param {string} [skin] */
const level = (change, skin) => text({ ...base, ...change }, skin);
/** @param {number} solved @param {number} score @param {string} [skin] */
const blitz = (solved, score, skin) =>
	text({ ...base, mode: 'blitz', title: 'Time!', colors: 0, capacity: 0, solved, score }, skin);

test('a daily shows its finished board, its stars and moves, and its streak', () => {
	assert.equal(
		text(daily({ stars: 3 })),
		`Balls Daily · Dec 31
🔴🔵🟡🟢🟣🟠🌐
🔴🔵🟡🟢🟣🟠🌐
🔴🔵🟡🟢🟣🟠🌐
🔴🔵🟡🟢🟣🟠🌐
⭐⭐⭐ 41 moves (par 32) · 🔥 6
https://balls.ihtfy.com`
	);
	assert.match(shareText(daily(), undefined, 'en-GB'), /^Balls Daily · 31 Dec\n/);
	assert.doesNotMatch(text(daily({ streak: 1 })), /🔥/u);
});

test('tubes are as tall as the real ones, and one star and one move read as expected', () => {
	assert.equal(
		level({ title: 'Level 1', colors: 2, capacity: 3, stars: 1, moves: 1, par: 1 }),
		`Balls · Level 1
🔴🔵
🔴🔵
🔴🔵
⭐ 1 move (par 1)
https://balls.ihtfy.com`
	);
});

test('more than 8 colors take two blocks, the larger first', () => {
	assert.equal(level({ colors: 8 }).split('\n')[1], '🔴🔵🟡🟢🟣🟠🌐🌸');
	assert.equal(
		level({ colors: 9, capacity: 5 }),
		`Balls · Level 12
🔴🔵🟡🟢🟣
🔴🔵🟡🟢🟣
🔴🔵🟡🟢🟣
🔴🔵🟡🟢🟣
🔴🔵🟡🟢🟣

🟠🌐🌸🥎
🟠🌐🌸🥎
🟠🌐🌸🥎
🟠🌐🌸🥎
🟠🌐🌸🥎
⭐⭐ 41 moves (par 32)
https://balls.ihtfy.com`
	);
	const rows = level({ colors: 14 }).split('\n');
	assert.deepEqual([rows[1], rows[6]], ['🔴🔵🟡🟢🟣🟠🌐', '🌸🥎🌍⚪🟤🧿⚫']);
});

test('an emoji skin sends its own emoji, except one older phones lack', () => {
	assert.equal(level({ colors: 4 }, 'critters').split('\n')[1], '🦊🐳🐥🐸');
	assert.equal(level({ colors: 4 }, 'fruit').split('\n')[1], '🍓🔵🍋🥝');
	assert.equal(level({ colors: 4 }, 'neon'), level({ colors: 4 }));
	assert.equal(blitz(7, 1, 'fruit').split('\n')[1], '🍓🔵🍋🥝🍇🍊🍓');
});

test('Blitz shows a ball per puzzle, 8 to a row and as many rows as fit', () => {
	assert.equal(
		blitz(10, 12400),
		`Balls · Blitz
🔴🔵🟡🟢🟣🟠🔴🔵
🟡🟢
10 puzzles · 12,400 points
https://balls.ihtfy.com`
	);
	assert.equal(blitz(0, 0), 'Balls · Blitz\n0 puzzles · 0 points\nhttps://balls.ihtfy.com');
	assert.equal(blitz(80, 1).split('\n').length, 13);
	assert.equal(blitz(200, 1).split('\n').length, 13);
});

test('two solutions with the same stars and moves send the same text', () => {
	const quick = daily({ seconds: 40, score: 2000, lines: [{ label: 'Combo', points: 900 }] });
	const slow = daily({ seconds: 400, score: 1100 });
	assert.equal(text(quick), text(slow));
});

test('every result uses only emoji any phone draws in color, and fits one post', () => {
	const big = { stars: 3, moves: 9999, par: 999 };
	const texts = SKINS.flatMap(({ id }) => [
		// The most colors, and the most colors in the taller tubes.
		level({ ...big, colors: MAX_COLORS }, id),
		level({ ...big, colors: 11, capacity: 5, mode: 'zen', title: 'Zen · Wild' }, id),
		text(daily({ ...big, colors: 12, streak: 99999 }), id),
		blitz(200, 999_999_999, id)
	]);
	for (const sent of texts) {
		const symbols = sent.match(/[^ -~\n·]/gu) ?? [];
		// One code point each, none newer than 2019.
		for (const symbol of symbols) {
			assert.match(symbol, /^\p{Emoji_Presentation}$/u);
			assert.notEqual(symbol, '🫐');
		}
		// A post counts an emoji as 2 characters and a link as 23. `length` counts 1 or 2 per emoji.
		const plain = sent.replace(/https:\S+/, '').replace(/[^ -~\n·]/gu, '');
		assert.ok(plain.length + symbols.length * 2 + 23 < 280);
	}
});

test('share falls back to textarea execCommand copy when navigator.clipboard is missing or rejects', async () => {
	const prevNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
	const prevDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
	const prevMatchMedia = Object.getOwnPropertyDescriptor(globalThis, 'matchMedia');
	const prevHTMLElement = Object.getOwnPropertyDescriptor(globalThis, 'HTMLElement');

	class FakeElement {
		focused = false;
		removed = false;
		selected = false;
		value = '';
		readOnly = false;
		style = { cssText: '' };
		focus() {
			this.focused = true;
		}
		select() {
			this.selected = true;
		}
		setSelectionRange() {}
		remove() {
			this.removed = true;
		}
	}

	/** @type {FakeElement[]} */
	const appended = [];
	const prevActive = new FakeElement();
	/** @type {string[]} */
	const commands = [];
	let copiedValue = '';
	/** @type {boolean | Error} */
	let execResult = true;

	Object.defineProperty(globalThis, 'HTMLElement', { configurable: true, value: FakeElement });
	Object.defineProperty(globalThis, 'matchMedia', {
		configurable: true,
		value: () => ({ matches: false })
	});
	Object.defineProperty(globalThis, 'document', {
		configurable: true,
		value: {
			activeElement: prevActive,
			body: {
				appendChild(/** @type {FakeElement} */ el) {
					appended.push(el);
				}
			},
			createElement: () => new FakeElement(),
			execCommand(/** @type {string} */ cmd) {
				commands.push(cmd);
				if (execResult instanceof Error) throw execResult;
				if (execResult) copiedValue = appended.at(-1)?.value ?? '';
				return execResult;
			}
		}
	});

	try {
		Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });
		assert.equal(await share('result text'), 'copied');
		assert.deepEqual(commands, ['copy']);
		assert.equal(copiedValue, 'result text');
		assert.equal(appended[0]?.removed, true);
		assert.equal(prevActive.focused, true);

		Object.defineProperty(globalThis, 'navigator', {
			configurable: true,
			value: { clipboard: { writeText: () => Promise.reject(new Error('denied')) } }
		});
		assert.equal(await share('second result'), 'copied');
		assert.equal(copiedValue, 'second result');
		assert.equal(appended[1]?.removed, true);

		execResult = false;
		assert.equal(await share('refused result'), 'failed');
		assert.equal(appended[2]?.removed, true);

		execResult = new Error('boom');
		assert.equal(await share('throwing result'), 'failed');
		assert.equal(appended[3]?.removed, true);
	} finally {
		const restore = (
			/** @type {string} */ key,
			/** @type {PropertyDescriptor | undefined} */ desc
		) => {
			if (desc) Object.defineProperty(globalThis, key, desc);
			else Reflect.deleteProperty(globalThis, key);
		};
		restore('navigator', prevNavigator);
		restore('document', prevDocument);
		restore('matchMedia', prevMatchMedia);
		restore('HTMLElement', prevHTMLElement);
	}
});
