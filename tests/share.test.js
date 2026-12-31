import assert from 'node:assert/strict';
import { test } from 'node:test';
import { shareText } from '../src/lib/share.js';

const rank = { level: 1, title: 'Rookie', progress: 0, toNext: 1 };

/** @typedef {import('../src/lib/state/session.svelte.js').Result} Result */

/** @type {Result} */
const base = {
	mode: 'level',
	title: 'Level 12',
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
	date: '2026-12-31',
	streak: 6,
	...change
});
/** @param {Partial<Result>} change */
const level = (change) => shareText({ ...base, ...change }, 'en-US');
/** @param {number} solved @param {number} score */
const blitz = (solved, score) =>
	shareText(
		{ ...base, mode: 'blitz', title: 'Time!', stars: 0, moves: 0, par: 0, solved, score },
		'en-US'
	);

test('a daily shows its stars as tubes, its moves, and its streak', () => {
	assert.equal(
		shareText(daily(), 'en-US'),
		`Balls Daily · Dec 31
🔴🟡⚫
🔴🟡⚫
🔴🟡⚫
🔴🟡⚫
2 of 3 stars · 41 moves (par 32) · 🔥 6
https://balls.ihtfy.com`
	);
	assert.match(shareText(daily(), 'en-GB'), /^Balls Daily · 31 Dec\n/);
	assert.doesNotMatch(shareText(daily({ streak: 1 }), 'en-US'), /🔥/u);
});

test('a perfect and a one-star level read as expected', () => {
	assert.equal(
		level({ stars: 3, moves: 30 }),
		`Balls · Level 12
🔴🟡🔵
🔴🟡🔵
🔴🟡🔵
🔴🟡🔵
3 of 3 stars · 30 moves (par 32)
https://balls.ihtfy.com`
	);
	assert.equal(
		level({ stars: 1, moves: 1, par: 1 }),
		`Balls · Level 12
🔴⚫⚫
🔴⚫⚫
🔴⚫⚫
🔴⚫⚫
1 of 3 stars · 1 move (par 1)
https://balls.ihtfy.com`
	);
});

test('Blitz shows a ball per puzzle, 8 to a row and 3 rows at most', () => {
	assert.equal(
		blitz(10, 12400),
		`Balls · Blitz
🔴🟡🔵🔴🟡🔵🔴🟡
🔵🔴
10 puzzles · 12,400 points
https://balls.ihtfy.com`
	);
	assert.equal(
		blitz(0, 0),
		`Balls · Blitz
⚫
0 puzzles · 0 points
https://balls.ihtfy.com`
	);
	assert.deepEqual(
		blitz(40, 1)
			.split('\n')
			.slice(1, -2)
			.map((row) => row.length / 2),
		[8, 8, 8]
	);
});

test('two solutions with the same stars and moves send the same text', () => {
	const quick = daily({ seconds: 40, score: 2000, lines: [{ label: 'Combo', points: 900 }] });
	const slow = daily({ seconds: 400, score: 1100 });
	assert.equal(shareText(quick, 'en-US'), shareText(slow, 'en-US'));
});

test('every result uses only emoji any phone draws in color, and fits one post', () => {
	const texts = [0, 1, 2, 3].flatMap((stars) => [
		shareText(daily({ stars, moves: 9999, par: 999, streak: 99999 }), 'en-US'),
		level({ mode: 'zen', stars, title: 'Zen · Wild', moves: 9999, par: 999 })
	]);
	for (let solved = 0; solved <= 30; solved++) texts.push(blitz(solved, 999_999_999));
	for (const text of texts) {
		// A title, 1 to 7 rows of balls, the facts, and the link. Nothing else outside plain text
		// but the flame: one code point each, none newer than 2019.
		assert.match(text, /^[ -~·]+\n(?:[🔴🟡🔵⚫]{1,8}\n){1,7}[ -~·🔥]+\n[ -~]+$/u);
		const symbols = text.match(/[^ -~\n·]/gu) ?? [];
		// A post counts an emoji as 2 characters and a link as 23. `length` counts 1 or 2 per emoji.
		assert.ok(text.replace(/https:\S+/, '').length + symbols.length + 23 < 280);
	}
});
