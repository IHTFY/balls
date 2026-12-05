import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	dateKey,
	defaultProfile,
	isNextDay,
	mergeProfiles,
	sanitizeProfile,
	totalStars
} from '../src/lib/game/profile.js';
import { chapterOf, mapChapters, MAX_LEVEL } from '../src/lib/game/levels.js';
import { MAX_SCORE } from '../src/lib/game/scoring.js';
import { resumeBoard } from '../src/lib/game/snapshot.js';

test('missing or malformed saves fall back to defaults', () => {
	for (const raw of [null, undefined, 42, 'text', [], {}]) {
		assert.deepEqual(sanitizeProfile(raw), defaultProfile());
	}
});

test('valid values survive and invalid ones are replaced', () => {
	const p = sanitizeProfile({
		coins: 250,
		hints: -4,
		unlocked: 'seven',
		stars: { 1: 3, 2: 2, 3: 9, abc: 1, 0: 2 },
		best: { 1: 12, 2: 0 },
		owned: ['midnight', 'ocean', 'not-a-theme', 'neon'],
		theme: 'ocean',
		skin: 'gem',
		settings: { sound: false, music: 'yes', unknown: true },
		stats: { solved: 5, moves: NaN },
		achievements: { first: '2026-10-01', bad: 3 },
		daily: { done: { '2026-10-01': { moves: 30, stars: 2 }, nope: {} }, streak: 2, last: 'x' }
	});
	assert.equal(p.coins, 250);
	assert.equal(p.hints, 3);
	assert.deepEqual(p.stars, { 1: 3, 2: 2 });
	assert.equal(p.unlocked, 3, 'unlocked covers every cleared level');
	assert.deepEqual(p.best, { 1: 12 });
	assert.deepEqual(p.owned, ['midnight', 'glossy', 'ocean', 'neon']);
	assert.equal(p.theme, 'ocean');
	assert.equal(p.skin, 'glossy', 'unowned skins are not equipped');
	assert.equal(p.settings.sound, false);
	assert.equal(p.settings.music, true);
	assert.ok(!('unknown' in p.settings));
	assert.equal(p.stats.solved, 5);
	assert.equal(p.stats.moves, 0);
	assert.deepEqual(p.achievements, { first: '2026-10-01' });
	assert.deepEqual(Object.keys(p.daily.done), ['2026-10-01']);
	assert.equal(p.daily.streak, 2);
	assert.equal(p.daily.last, null);
	assert.equal(totalStars(p), 5);
});

test('saved levels stay within the level range and the map still builds', () => {
	const p = sanitizeProfile({ stars: { 2: 3, ['9'.repeat(400)]: 3, [MAX_LEVEL + 1]: 1 } });
	assert.ok(Number.isFinite(p.unlocked) && p.unlocked <= MAX_LEVEL, `unlocked ${p.unlocked}`);
	assert.deepEqual(p.stars, { 2: 3 }, 'stars past the last level are dropped');
	assert.equal(p.unlocked, 3);
	assert.equal(sanitizeProfile({ unlocked: 1e300 }).unlocked, MAX_LEVEL);
	assert.equal(sanitizeProfile({ best: { [MAX_LEVEL + 1]: 5 } }).best[MAX_LEVEL + 1], undefined);
	const last = mapChapters(MAX_LEVEL);
	assert.equal(last.at(-1), chapterOf(MAX_LEVEL), 'the map ends at the last level');
	assert.deepEqual(mapChapters(sanitizeProfile({ unlocked: 1e300 }).unlocked), last);
});

test('the saved score is capped', () => {
	assert.equal(sanitizeProfile({ score: 1e100 }).score, MAX_SCORE);
	assert.equal(sanitizeProfile({ score: 1234 }).score, 1234);
});

test('a profile round-trips through JSON unchanged', () => {
	const p = defaultProfile();
	p.coins = 999;
	p.stars = { 1: 2 };
	p.unlocked = 2;
	assert.deepEqual(sanitizeProfile(JSON.parse(JSON.stringify(p))), p);
});

test('a save from before resets were counted loads with its progress', () => {
	const old = /** @type {Record<string, unknown>} */ ({
		...defaultProfile(),
		coins: 640,
		unlocked: 9
	});
	delete old.resets;
	const p = sanitizeProfile(JSON.parse(JSON.stringify(old)));
	assert.equal(p.resets, 0);
	assert.equal(p.coins, 640);
	assert.equal(p.unlocked, 9);
	assert.equal(sanitizeProfile({ resets: 2 }).resets, 2);
	assert.equal(sanitizeProfile({ resets: 'many' }).resets, 0);
});

/** @param {(p: ReturnType<typeof defaultProfile>) => void} change */
function profileWith(change) {
	const p = sanitizeProfile({
		coins: 500,
		unlocked: 4,
		stars: { 1: 3, 2: 2, 3: 1 },
		best: { 1: 10, 2: 14, 3: 20 },
		score: 9000,
		owned: ['ocean'],
		stats: { solved: 3, moves: 44, seconds: 300, bestCombo: 2, fastest: 50, blitzBest: 700 },
		achievements: { first: '2026-10-01' },
		daily: { done: { '2026-10-01': { moves: 30, stars: 2, seconds: 80 } }, streak: 1, best: 1 },
		saved: { mode: 'level', level: 4, game: { moves: 2, seconds: 10 } }
	});
	change(p);
	return p;
}

test('merging keeps every profile field, and changes nothing when only one copy changed', () => {
	const base = profileWith(() => {});
	const changed = profileWith((p) => {
		p.coins = 20;
		p.unlocked = 6;
		p.stars[4] = 3;
		p.best[1] = 8;
		p.owned.push('neon');
		p.theme = 'ocean';
		p.settings.music = false;
		p.stats.solved = 5;
		p.stats.fastest = 31;
		p.achievements.combo = '2026-10-02';
		p.daily.done['2026-10-02'] = { moves: 12, stars: 3, seconds: 40 };
		p.daily.streak = 2;
		p.daily.last = '2026-10-02';
		p.gift = { last: '2026-10-02', streak: 3 };
		p.tutorialDone = true;
		p.saved = null;
	});
	assert.deepEqual(Object.keys(mergeProfiles(base, base, base)), Object.keys(defaultProfile()));
	assert.equal(JSON.stringify(mergeProfiles(base, base, changed)), JSON.stringify(changed));
	assert.deepEqual(mergeProfiles(base, changed, base), changed);
	// A reset from a version that did not count resets: an unchanged copy takes it whole.
	assert.deepEqual(mergeProfiles(base, base, defaultProfile()), defaultProfile());
	// Such a save never lowers the count of resets this copy holds.
	const counted = profileWith((p) => (p.resets = 2));
	assert.equal(mergeProfiles(counted, counted, base).resets, 2);
});

test('totals changed in two copies at once take both changes', () => {
	const base = profileWith(() => {});
	const mine = profileWith((p) => {
		p.coins += 40;
		p.score += 500;
		p.hints -= 1;
		p.stats.solved += 1;
		p.stats.seconds += 30;
	});
	const theirs = profileWith((p) => {
		p.coins -= 300;
		p.score += 250;
		p.hints += 2;
		p.tubes += 1;
		p.stats.solved += 2;
		p.stats.seconds += 12;
	});
	const merged = mergeProfiles(base, mine, theirs);
	assert.equal(merged.coins, 240);
	assert.equal(merged.score, 9750);
	assert.equal(merged.hints, base.hints + 1);
	assert.equal(merged.tubes, base.tubes + 1);
	assert.equal(merged.stats.solved, 6);
	assert.equal(merged.stats.seconds, 342);
	const spent = profileWith((p) => (p.coins -= 400));
	assert.equal(mergeProfiles(base, spent, spent).coins, 0, 'coins never go below zero');
	const rich = profileWith((p) => (p.score = MAX_SCORE - 10));
	assert.equal(mergeProfiles(base, rich, theirs).score, MAX_SCORE);
	// The top score in another copy is exact after a merge with nothing changed here.
	const top = profileWith((p) => (p.score = MAX_SCORE));
	const near = profileWith((p) => (p.score = MAX_SCORE - 1));
	assert.equal(mergeProfiles(near, near, top).score, MAX_SCORE);
});

test('records changed in two copies at once keep the better one', () => {
	const base = profileWith(() => {});
	const mine = profileWith((p) => {
		p.unlocked = 5;
		p.stars[3] = 2;
		p.stars[4] = 1;
		p.best[3] = 18;
		p.best[4] = 30;
		p.stats.bestCombo = 5;
		p.stats.fastest = 45;
		p.stats.blitzBest = 600;
		p.daily.best = 3;
	});
	const theirs = profileWith((p) => {
		p.unlocked = 8;
		p.stars[3] = 3;
		p.stars[7] = 2;
		p.best[3] = 16;
		p.stats.bestCombo = 4;
		p.stats.fastest = 48;
		p.stats.blitzBest = 900;
		p.daily.best = 2;
	});
	const merged = mergeProfiles(base, mine, theirs);
	assert.equal(merged.unlocked, 8);
	assert.deepEqual(merged.stars, { 1: 3, 2: 2, 3: 3, 4: 1, 7: 2 });
	assert.deepEqual(merged.best, { 1: 10, 2: 14, 3: 16, 4: 30 });
	assert.equal(merged.stats.bestCombo, 5);
	assert.equal(merged.stats.fastest, 45);
	assert.equal(merged.stats.blitzBest, 900);
	assert.equal(merged.daily.best, 3);
	const first = profileWith((p) => (p.stats.fastest = 0));
	assert.equal(
		mergeProfiles(
			first,
			profileWith(() => {}),
			first
		).stats.fastest,
		50,
		'a first record is kept'
	);
});

test('other values changed in two copies at once stay as this copy has them', () => {
	const base = profileWith(() => {});
	const mine = profileWith((p) => {
		p.settings.sound = false;
		p.owned.push('sunset');
		p.theme = 'sunset';
		p.achievements.combo = '2026-10-02';
		p.saved = { mode: 'daily', date: '2026-10-02', game: { moves: 1, seconds: 3 } };
	});
	const theirs = profileWith((p) => {
		p.settings.sound = true;
		p.settings.music = false;
		p.owned.push('gem');
		p.theme = 'ocean';
		p.skin = 'gem';
		p.achievements.rich = '2026-10-03';
		p.saved = { mode: 'level', level: 4, game: { moves: 9, seconds: 60 } };
	});
	const merged = mergeProfiles(base, mine, theirs);
	assert.equal(merged.settings.sound, false);
	assert.equal(merged.settings.music, false);
	assert.deepEqual(merged.owned, ['midnight', 'glossy', 'ocean', 'gem', 'sunset']);
	assert.equal(merged.theme, 'sunset');
	assert.equal(merged.skin, 'gem');
	assert.deepEqual(Object.keys(merged.achievements), ['first', 'rich', 'combo']);
	assert.deepEqual(merged.saved, mine.saved);
	assert.deepEqual(sanitizeProfile(JSON.parse(JSON.stringify(merged))), merged);
});

test('a saved game whose clock alone ran in one copy gives way to a move made in the other', () => {
	const game = { moves: 0, seconds: 10, history: [] };
	/** @param {object} changes */
	const saving = (changes) =>
		profileWith((p) => (p.saved = { mode: 'level', level: 6, game: { ...game, ...changes } }));
	const base = saving({});
	const ticked = saving({ seconds: 11 });
	const movedAt = (/** @type {number} */ seconds) =>
		saving({ moves: 1, seconds, history: [{ from: 0, to: 1, count: 1 }] });
	const moved = movedAt(10);
	// The clock does not go back to where the other copy's stood.
	assert.deepEqual(mergeProfiles(base, ticked, moved).saved, movedAt(11).saved);
	assert.deepEqual(mergeProfiles(base, moved, ticked).saved, moved.saved);
	// With only clocks run in both, the longer one stays.
	const clock = (/** @type {any} */ p) => p.saved.game.seconds;
	assert.equal(clock(mergeProfiles(base, ticked, saving({ seconds: 12 }))), 12);
	assert.equal(clock(mergeProfiles(base, saving({ seconds: 12 }), ticked)), 12);
	// A game the other copy finished or left gives way to one played on here.
	const left = profileWith((p) => (p.saved = null));
	assert.deepEqual(mergeProfiles(base, moved, left).saved, moved.saved);
	assert.equal(mergeProfiles(base, ticked, left).saved, null);
});

test('fields a saved game carries for other modes do not count as a change to it', () => {
	const game = { moves: 0, seconds: 10, history: [] };
	const daily = { mode: 'daily', date: '2026-10-02', level: 6, preset: 'easy', seed: 5, game };
	const base = profileWith((p) => (p.saved = daily));
	// This copy's clock ran, and it saved the level it last showed in the unused field.
	const ticked = profileWith(
		(p) => (p.saved = { ...daily, level: 1, game: { ...game, seconds: 11 } })
	);
	const played = { ...game, moves: 1, history: [{ from: 0, to: 1, count: 1 }] };
	const moved = profileWith((p) => (p.saved = { ...daily, game: played }));
	assert.deepEqual(mergeProfiles(base, ticked, moved).saved, {
		...daily,
		game: { ...played, seconds: 11 }
	});
	// The fields that name the game still do.
	const otherDay = profileWith((p) => (p.saved = { ...daily, date: '2026-10-03' }));
	assert.deepEqual(mergeProfiles(base, otherDay, moved).saved, otherDay.saved);
	const otherSeed = profileWith((p) => (p.saved = { ...daily, seed: 6 }));
	assert.deepEqual(mergeProfiles(base, otherSeed, moved).saved, otherSeed.saved);
});

test('a game this copy made but did not save gives way to moves the other copy saved in it', () => {
	const move = (/** @type {number} */ from) => ({ from, to: 3, count: 1 });
	const game = {
		start: [[1], [2]],
		capacity: 4,
		par: 9,
		moves: 0,
		seconds: 0,
		history: [],
		undos: 0
	};
	/** @param {object} changes */
	const saving = (changes) =>
		profileWith(
			(p) => (p.saved = { mode: 'level', level: 6, seed: 1, game: { ...game, ...changes } })
		);
	const made = saving({ seconds: 3 });
	const movedAt = (/** @type {number} */ seconds) =>
		saving({ moves: 1, seconds, history: [move(0)] });
	const moved = movedAt(2);
	// Whether nothing was saved before or another puzzle was, keeping the longer clock.
	for (const base of [profileWith((p) => (p.saved = null)), profileWith(() => {})])
		assert.deepEqual(mergeProfiles(base, made, moved).saved, movedAt(3).saved);
	// A different deal of the puzzle is a different game, kept as this copy has it.
	const dealt = saving({ seconds: 3, start: [[2], [1]] });
	assert.deepEqual(mergeProfiles(made, dealt, moved).saved, dealt.saved);
	// A move taken back here is not undone there, though the history here is the start of theirs.
	const twice = saving({ moves: 2, history: [move(0), move(1)] });
	const undone = saving({ moves: 1, history: [move(0)], undos: 1 });
	assert.deepEqual(mergeProfiles(moved, undone, twice).saved, undone.saved);
	// Nor is a restart here, a new play of the board, whatever was saved before it.
	const restarted = saving({ attempt: 'b' });
	for (const base of [moved, made, profileWith((p) => (p.saved = null))]) {
		assert.deepEqual(mergeProfiles(base, restarted, moved).saved, restarted.saved);
		assert.deepEqual(mergeProfiles(base, restarted, twice).saved, restarted.saved);
	}
	// Played on after the restart, in either copy, it is the same play again.
	const restartedMoved = saving({ attempt: 'b', moves: 1, history: [move(1)] });
	assert.deepEqual(mergeProfiles(made, restarted, restartedMoved).saved, restartedMoved.saved);
	// A replay that repeats the earlier moves is not the earlier play, nor takes up its clock.
	const replayed = saving({ attempt: 'c', moves: 1, seconds: 1, history: [move(0)] });
	const nothing = profileWith((p) => (p.saved = null));
	assert.deepEqual(mergeProfiles(nothing, replayed, twice).saved, replayed.saved);
	assert.deepEqual(mergeProfiles(nothing, replayed, movedAt(50)).saved, replayed.saved);
	// A hint or tube used here keeps this copy's game.
	const hinted = saving({ moves: 1, history: [move(0)], hintsUsed: 1 });
	assert.deepEqual(mergeProfiles(moved, hinted, twice).saved, hinted.saved);
	// So does a count that is not a whole number, without stopping the merge.
	const odd = saving({ moves: 2, history: [move(0), move(1)], undos: { toString: 0 } });
	assert.deepEqual(mergeProfiles(made, moved, odd).saved, moved.saved);
	assert.deepEqual(mergeProfiles(made, odd, twice).saved, odd.saved);
});

test('a saved game with a mode that is not a string merges as any other change', () => {
	const odd = profileWith((p) => (p.saved = { mode: { toString: 1 }, game: { history: [] } }));
	const base = profileWith((p) => (p.saved = null));
	assert.deepEqual(mergeProfiles(base, odd, odd).saved, odd.saved);
	assert.deepEqual(mergeProfiles(odd, odd, base).saved, null);
});

test('dates use the local calendar', () => {
	assert.equal(dateKey(new Date(2026, 0, 5)), '2026-01-05');
	assert.ok(isNextDay('2026-12-31', '2027-01-01'));
	assert.ok(isNextDay('2026-03-08', '2026-03-09'));
	assert.ok(!isNextDay('2026-03-08', '2026-03-10'));
});

test('saved games are only resumed when they are legal positions', () => {
	const ball = (/** @type {number} */ id, /** @type {number} */ color) => ({
		id,
		color,
		hidden: false
	});
	const valid = (/** @type {unknown} */ s) => resumeBoard(s, { colors: 2, capacity: 2, empty: 1 });
	const start = [[ball(0, 0), ball(1, 1)], [ball(2, 1), ball(3, 0)], []];
	const good = {
		start,
		tubes: [[ball(0, 0)], [ball(2, 1), ball(3, 0)], [ball(1, 1)]],
		history: [{ from: 0, to: 2, count: 1 }],
		capacity: 2,
		par: 4,
		moves: 1,
		seconds: 5,
		undos: 0,
		hintsUsed: 0,
		tubesAdded: 0,
		bestCombo: 0
	};
	assert.ok(valid(good));
	assert.ok(valid({ ...good, tubes: [...good.tubes, []], tubesAdded: 1 }));
	assert.ok(!valid(null));
	assert.ok(!valid({ ...good, moves: -1 }), 'negative counts');
	assert.ok(!valid({ ...good, tubes: good.tubes.slice(0, 2) }), 'a missing tube');
	assert.ok(
		!valid({ ...good, tubes: [[ball(0, 0), ball(1, 1), ball(2, 1)], [ball(3, 0)], []] }),
		'an overfull tube'
	);
	assert.ok(
		!valid({ ...good, tubes: [[ball(0, 1)], [ball(2, 1), ball(3, 0)], [ball(1, 1)]] }),
		'a ball changed color'
	);
	assert.ok(
		!valid({ ...good, history: [{ from: 0, to: 9, count: 1 }] }),
		'history names a missing tube'
	);
	assert.ok(
		!valid({ ...good, tubes: [[{ id: 0, color: 0 }], good.tubes[1], good.tubes[2]] }),
		'a malformed ball'
	);
	assert.ok(
		valid({
			...good,
			tubes: [[ball(0, 0), ball(3, 0)], [ball(2, 1)], [ball(1, 1)]],
			history: [...good.history, { from: 1, to: 0, count: 1 }],
			moves: 2
		}),
		'a longer game'
	);
	assert.ok(
		!valid({ ...good, moves: 0 }),
		'the move count does not match the history, so undo would go below zero'
	);
	assert.ok(
		!valid({ ...good, moves: 2, history: [...good.history, { from: 0, to: 2, count: 1 }] }),
		'history moves a ball that is not where it says'
	);
	assert.ok(
		!valid({ ...good, history: [{ from: 1, to: 2, count: 1 }] }),
		'history does not lead to this board'
	);
	assert.ok(
		!valid({
			...good,
			tubes: [[], [ball(2, 1), ball(3, 0)], [ball(0, 0), ball(1, 1)]],
			history: [{ from: 0, to: 2, count: 2 }],
			moves: 2
		}),
		'history moves two colors at once'
	);
	assert.ok(
		!valid({
			...good,
			tubes: [[ball(0, 0)], [ball(2, 1)], [ball(1, 1), ball(3, 0)]],
			history: [...good.history, { from: 1, to: 2, count: 1 }],
			moves: 2
		}),
		'history drops a ball onto another color'
	);
	assert.ok(
		valid({ ...good, tubes: [...good.tubes, [], []], tubesAdded: 2 }),
		'every tube a puzzle can add'
	);
	assert.ok(
		!valid({ ...good, tubes: [...good.tubes, [], [], []], tubesAdded: 3 }),
		'more tubes added than a puzzle allows'
	);
});

test('a saved game is only resumed as a board dealt for its puzzle', () => {
	/** @param {number[][]} board colors, bottom to top */
	const save = (board, capacity = 2) => {
		let id = 0;
		const start = board.map((tube) => tube.map((color) => ({ id: id++, color, hidden: false })));
		return {
			start,
			tubes: start,
			history: [],
			capacity,
			par: 3,
			moves: 0,
			seconds: 0,
			undos: 0,
			hintsUsed: 0,
			tubesAdded: 0,
			bestCombo: 0
		};
	};
	const spec = { colors: 2, capacity: 2, empty: 1 };
	assert.ok(resumeBoard(save([[0, 1], [1, 0], []]), spec));
	assert.ok(resumeBoard(save([[0], [1, 1], [0]]), spec), 'a scrambled start');
	assert.ok(
		resumeBoard(save([[1, 0, 2], [2, 1, 0], [0, 2, 1], [], []], 3), {
			colors: 3,
			capacity: 3,
			empty: 2,
			mystery: true
		}),
		'another shape'
	);
	assert.ok(!resumeBoard(save([[0]]), spec), 'a single tube with one ball: no move at all');
	assert.ok(!resumeBoard(save([[0]], 3), { ...spec, capacity: 3 }), 'the right capacity alone');
	assert.ok(!resumeBoard(save([[0, 1], [1, 0], []], 3), spec), 'another capacity');
	assert.ok(
		!resumeBoard(
			save([
				[0, 1],
				[1, 0]
			]),
			spec
		),
		'a tube missing'
	);
	assert.ok(!resumeBoard(save([[0, 1], [1, 0], [], []]), spec), 'a tube too many');
	assert.ok(!resumeBoard(save([[0, 0], [0, 1], []]), spec), 'a color short');
	assert.ok(!resumeBoard(save([[0, 1], [1, 0], [2]]), spec), 'a color the puzzle does not have');
	assert.ok(!resumeBoard(save([[0, 1], [1, 2], []]), spec), 'a color replaced');
	assert.ok(
		!resumeBoard(save([[1, 0], [2, 0], [1], [2]]), { colors: 3, capacity: 2, empty: 1 }),
		'the right shape with no move to make'
	);
	assert.ok(
		!resumeBoard(save([[0, 0], [1, 1], []]), spec),
		'already sorted: only finished tubes to move'
	);
	const twins = save([[0, 1], [1, 0], []]);
	twins.start[1][0].id = 0;
	assert.ok(!resumeBoard(twins, spec), 'two balls with one id');
});
