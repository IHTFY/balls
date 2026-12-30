// Several copies of the game open at once, as in two tabs, over the one saved game they share.
import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';
import './helpers/runes-loader.js';
import { dailySpec, levelSpec, ZEN_PRESETS } from '../src/lib/game/levels.js';
import { STORAGE_KEY } from '../src/lib/game/profile.js';
import { usefulMoves } from '../src/lib/game/rules.js';
import { solve } from '../src/lib/game/solver.js';

/** @typedef {typeof import('../src/lib/state/session.svelte.js')} Session */
/** @typedef {typeof import('../src/lib/state/profile.svelte.js')} Store */
/** @typedef {Awaited<ReturnType<typeof openCopy>>} Copy */

// Whatever happens in one copy happens later than what happened before it in another.
let now = Date.now();
mock.method(Date, 'now', () => ++now);
// The same Zen boards and attempt ids in every run, since a random board can run out of moves.
let draws = 0;
mock.method(Math, 'random', () => (++draws * 0.6180339887) % 1);

const settle = () => new Promise((resolve) => setImmediate(resolve));
let copies = 0;

/** Opens the game as a new tab or a reload does, reading what is stored at that moment. */
async function openCopy() {
	const copy = `?copy=${++copies}`;
	/** @type {Session} */
	const session = await import(`../src/lib/state/session.svelte.js${copy}`);
	/** @type {Store} */
	const store = await import(`../src/lib/state/profile.svelte.js${copy}`);
	// What the puzzle screen does with the board's events.
	session.game.on((event) => {
		if (['move', 'undo', 'restart'].includes(event.type)) session.save();
		else if (event.type === 'win') session.finish(event.version);
	});
	return { ...session, ...store };
}

/** Tells the open copies that storage changed, as the browser does some time after it does. */
const announce = () =>
	window.dispatchEvent(Object.assign(new Event('storage'), { key: STORAGE_KEY }));

const SLOTS = { level: 'saved', daily: 'savedDaily', zen: 'savedZen' };
/** @param {keyof typeof SLOTS} [mode] */
const storedGame = (mode = 'level') =>
	JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')[SLOTS[mode]];

/**
 * Moves the balls a useful move moves.
 * @param {Copy} copy
 * @param {number} [choice] which of the useful moves
 */
function move({ game }, choice = 0) {
	const [from, to] = usefulMoves(game.colorTubes, game.capacity)[choice];
	const moves = game.moves;
	game.tap(from);
	game.tap(to);
	assert.equal(game.moves, moves + 1);
}

/** @param {Copy} copy */
function win({ game }) {
	const solution = solve(game.colorTubes, game.capacity);
	assert.equal(solution.status, 'solved');
	for (const [from, to] of solution.moves) {
		game.tap(from);
		game.tap(to);
	}
	assert.equal(game.won, true);
}

const board = (/** @type {Copy} */ { game }) => JSON.stringify([game.tubes, game.history]);
/** @param {keyof typeof SLOTS} [mode] */
const storedBoard = (mode) =>
	JSON.stringify([storedGame(mode).game.tubes, storedGame(mode).game.history]);

const starts = {
	level: (/** @type {Copy} */ copy) => copy.startLevel(6),
	daily: (/** @type {Copy} */ copy) => copy.startDaily(),
	zen: (/** @type {Copy} */ copy) => copy.startZen('easy')
};
const modes = /** @type {(keyof typeof starts)[]} */ (Object.keys(starts));

beforeEach(() => {
	draws = 0;
	localStorage.removeItem(STORAGE_KEY);
	// Closes the copies the last test opened: they hear no more events.
	Object.defineProperty(globalThis, 'window', { value: new EventTarget(), configurable: true });
});

/**
 * Two copies showing the same stored game.
 * @param {keyof typeof starts} mode
 */
async function twoCopies(mode) {
	const a = await openCopy();
	starts[mode](a);
	await settle();
	a.persist();
	const b = await openCopy();
	starts[mode](b);
	assert.equal(b.session.loading, false, 'the second copy resumes the save');
	assert.equal(board(b), board(a));
	return { a, b };
}

for (const mode of modes) {
	test(`a copy left on a ${mode} game takes up the moves another made in it`, async () => {
		const { a, b } = await twoCopies(mode);
		b.tick(20);
		move(b);
		move(b);
		b.persist();
		announce();
		assert.equal(board(a), board(b));
		a.tick();
		a.persist();
		assert.equal(storedBoard(mode), board(b));
		assert.equal(storedGame(mode).game.seconds, 21, "the other copy's clock goes on here");
		const later = await openCopy();
		starts[mode](later);
		assert.equal(board(later), board(b));
		// The moves are this copy's own from then on.
		assert.equal(a.game.undo(), true);
		a.persist();
		assert.equal(storedGame(mode).game.moves, 1);
	});

	test(`a copy that missed the event takes up the moves in a ${mode} game when it returns`, async () => {
		const { a, b } = await twoCopies(mode);
		a.tick(5);
		move(b);
		b.persist();
		a.refresh();
		assert.equal(board(a), board(b));
		a.tick();
		a.persist();
		assert.equal(storedBoard(mode), board(b));
	});

	test(`moves saved elsewhere in a ${mode} game are there when it is started again here`, async () => {
		const { a, b } = await twoCopies(mode);
		move(b);
		b.persist();
		starts[mode](a);
		assert.equal(a.session.loading, false, 'the save resumes');
		assert.equal(board(a), board(b));
	});

	test(`a ${mode} game dealt in two copies at once keeps the moves made in either`, async () => {
		const [a, b] = [await openCopy(), await openCopy()];
		for (const copy of [a, b]) starts[mode](copy);
		await settle();
		move(b);
		b.persist();
		a.persist();
		assert.equal(storedBoard(mode), board(b));
		a.tick();
		a.persist();
		assert.equal(storedBoard(mode), board(b));
	});

	test(`a ${mode} game still being made takes up one saved elsewhere meanwhile`, async () => {
		const [a, b] = [await openCopy(), await openCopy()];
		starts[mode](b);
		await settle();
		starts[mode](a);
		assert.equal(a.session.loading, true);
		move(b);
		b.persist();
		await settle();
		assert.equal(a.session.loading, false);
		assert.equal(board(a), board(b));
		a.persist();
		assert.equal(storedBoard(mode), board(b));
	});

	test(`a ${mode} game won in one copy is not brought back by the board left in another`, async () => {
		const { a, b } = await twoCopies(mode);
		move(a);
		a.persist();
		b.refresh();
		win(b);
		b.persist();
		a.refresh();
		a.tick();
		a.persist();
		assert.ok(!storedGame(mode)?.game);
		starts[mode](a);
		await settle();
		assert.deepEqual(a.game.history, [], 'it starts from the deal');
	});
}

test('of moves made in two copies, the last one made wins, whichever is stored first', async () => {
	for (const firstStored of ['a', 'b']) {
		localStorage.removeItem(STORAGE_KEY);
		const { a, b } = await twoCopies('level');
		// More moves do not make a game newer.
		move(a);
		move(a);
		move(b, 1);
		for (const copy of firstStored === 'a' ? [a, b] : [b, a]) copy.persist();
		for (const copy of [a, b]) {
			copy.refresh();
			copy.persist();
			assert.equal(board(copy), board(b));
		}
		assert.equal(storedBoard(), board(b));
	}
});

test('an undo or a restart in one copy is not undone by another', async () => {
	const { a, b } = await twoCopies('level');
	move(a);
	move(a);
	a.persist();
	b.refresh();
	b.game.undo();
	b.persist();
	a.tick();
	a.persist();
	assert.equal(storedGame().game.moves, 1);
	assert.equal(a.game.moves, 1);
	b.game.restart();
	b.persist();
	a.tick();
	a.persist();
	assert.equal(storedGame().game.moves, 0);
	assert.equal(a.game.moves, 0);
});

test('a restart before the first save is kept over moves made earlier in another copy', async () => {
	const [a, b] = [await openCopy(), await openCopy()];
	for (const copy of [a, b]) copy.startLevel(6);
	await settle();
	move(b);
	move(a);
	a.game.restart();
	b.persist();
	a.persist();
	assert.deepEqual(a.game.history, []);
	assert.deepEqual(storedGame().game.history, []);
});

test('a hint used in one copy is not lost to the board left in another', async () => {
	const { a, b } = await twoCopies('level');
	assert.equal(await b.requestHint(), 'ok');
	b.persist();
	a.tick();
	a.persist();
	assert.equal(storedGame().game.hintsUsed, 1);
	assert.equal(a.game.hintsUsed, 1);
	// The clock of the other copy alone does not take the hint shown here away.
	assert.notEqual(b.game.hint, null);
	a.tick(5);
	a.persist();
	announce();
	assert.notEqual(b.game.hint, null);
	assert.equal(b.game.seconds, a.game.seconds);
});

test('a save of another puzzle is kept until this copy plays again', async () => {
	const { a, b } = await twoCopies('level');
	const shown = board(a);
	b.startLevel(5);
	await settle();
	move(b);
	b.persist();
	announce();
	a.tick();
	a.persist();
	assert.equal(board(a), shown, 'the board here stays');
	assert.equal(storedGame().level, 5, 'its clock does not save over the other game');
	move(a);
	a.tick();
	a.persist();
	assert.equal(storedGame().level, 6);
	assert.equal(storedGame().game.seconds, 2, 'the clock here saves again');
});

test('a level won with its last move leaves a Daily started elsewhere meanwhile', async () => {
	const { a, b } = await twoCopies('level');
	const moves = solve(a.game.colorTubes, a.game.capacity).moves ?? [];
	for (const [from, to] of moves.slice(0, -1)) {
		a.game.tap(from);
		a.game.tap(to);
	}
	a.persist();
	b.startDaily();
	await settle();
	for (let i = 0; i < 3; i++) move(b);
	b.persist();
	announce();
	win(a);
	assert.ok(a.session.result);
	a.persist();
	announce();
	b.tick();
	b.persist();
	const later = await openCopy();
	later.startDaily();
	assert.equal(later.game.moves, 3);
	assert.equal(board(later), board(b));
	assert.equal(later.profile.unlocked, 7, 'the win is stored too');
});

test('a level won before the event of a save made elsewhere arrives leaves that save', async () => {
	const { a, b } = await twoCopies('level');
	const moves = solve(a.game.colorTubes, a.game.capacity).moves ?? [];
	for (const [from, to] of moves.slice(0, -1)) {
		a.game.tap(from);
		a.game.tap(to);
	}
	a.persist();
	b.startLevel(5);
	await settle();
	move(b);
	b.persist();
	win(a);
	a.persist();
	assert.equal(storedGame().level, 5);
	assert.equal(storedBoard(), board(b));
	assert.equal(a.profile.unlocked, 7);
});

test('moves saved in another puzzle while a level is being made stay until a move here', async () => {
	const [a, b] = [await openCopy(), await openCopy()];
	b.startLevel(5);
	await settle();
	a.startLevel(6);
	assert.equal(a.session.loading, true);
	move(b);
	b.persist();
	await settle();
	assert.equal(a.session.loading, false);
	a.tick();
	a.persist();
	assert.equal(storedGame().level, 5);
	assert.equal(storedBoard(), board(b));
	move(a);
	a.persist();
	assert.equal(storedGame().level, 6);
});

test('an extra tube bought in another puzzle while a level is being made stays', async () => {
	const [a, b] = [await openCopy(), await openCopy()];
	b.profile.coins = 1000;
	b.startLevel(5);
	await settle();
	a.startLevel(6);
	assert.equal(b.addTube(), 'ok');
	b.persist();
	await settle();
	a.persist();
	assert.equal(storedGame().level, 5);
	assert.equal(storedGame().game.tubesAdded, 1);
});

test('moves saved elsewhere while the next Zen puzzle is being made stay, even after the clock is set back', async () => {
	const { a, b } = await twoCopies('zen');
	a.startZen('medium');
	await settle();
	win(a);
	a.persist();
	b.refresh();
	a.next();
	assert.equal(a.session.loading, true);
	now -= 60_000;
	move(b);
	now += 60_000;
	b.persist();
	await settle();
	assert.equal(a.session.loading, false);
	a.tick();
	a.persist();
	assert.equal(storedGame('zen').preset, 'easy');
	assert.equal(storedBoard('zen'), board(b));
});

for (const arrived of [true, false])
	test(`a hint still being searched for is dropped when another puzzle is saved elsewhere, its event ${arrived ? 'in' : 'still to come'}`, async () => {
		const { a, b } = await twoCopies('level');
		b.startLevel(5);
		await settle();
		const hints = a.profile.hints;
		const hint = a.requestHint();
		move(b);
		b.persist();
		if (arrived) announce();
		assert.equal(await hint, 'busy');
		assert.equal(a.session.hintBusy, false);
		assert.equal(a.profile.hints, hints);
		a.persist();
		assert.equal(storedGame().level, 5);
		assert.equal(storedBoard(), board(b));
	});

test('a Zen save of another puzzle with the same preset does not replace the board here', async () => {
	const { a, b } = await twoCopies('zen');
	const shown = board(a);
	b.startZen('easy', true);
	await settle();
	move(b);
	b.persist();
	announce();
	assert.equal(board(a), shown);
	a.tick();
	a.persist();
	assert.equal(storedBoard('zen'), board(b));
});

test('a replay in one copy does not take up the clock of the board left in another', async () => {
	const { a, b } = await twoCopies('level');
	a.tick(50);
	win(b);
	b.replay();
	b.persist();
	a.refresh();
	assert.equal(a.game.seconds, 0);
	a.tick();
	a.persist();
	assert.equal(storedGame().game.seconds, 1);
	assert.equal(storedBoard(), board(b));
});

test('a damaged save from another copy is left for that copy', async () => {
	const { a, b } = await twoCopies('level');
	const shown = board(a);
	move(b);
	b.persist();
	const theirs = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
	theirs.saved.game.history = [{ from: 99, to: 0, count: 1 }];
	localStorage.setItem(STORAGE_KEY, JSON.stringify(theirs));
	announce();
	a.tick();
	a.persist();
	assert.equal(board(a), shown);
	assert.deepEqual(storedGame(), theirs.saved, 'neither cleared nor saved over by the clock here');
});

test("the Daily takes up another copy's moves over a level move not stored yet", async () => {
	const { a, b } = await twoCopies('daily');
	a.startLevel(6);
	await settle();
	a.persist();
	b.refresh();
	move(b);
	move(a);
	b.persist();
	a.startDaily();
	await settle();
	assert.equal(board(a), board(b));
	a.persist();
	assert.equal(storedBoard('daily'), board(b));
});

test('a Daily started again elsewhere after a win here is not taken for the finished one', async () => {
	const a = await openCopy();
	a.startDaily();
	await settle();
	move(a);
	move(a);
	a.persist();
	win(a);
	a.persist();
	a.startLevel(6);
	await settle();
	a.persist();
	const b = await openCopy();
	b.startDaily();
	await settle();
	// The same first move as in the finished run.
	move(b);
	b.persist();
	move(a);
	a.startDaily();
	await settle();
	assert.equal(board(a), board(b));
	a.persist();
	assert.equal(storedBoard('daily'), board(b));
});

test('moves made before the Daily was won elsewhere, but stored after, do not bring it back', async () => {
	const { a, b } = await twoCopies('daily');
	move(b);
	move(b);
	win(a);
	a.persist();
	b.persist();
	assert.ok(!storedGame('daily')?.game);
	a.startDaily();
	await settle();
	assert.equal(a.game.won, false);
	assert.deepEqual(a.game.history, []);
});

test('moves made on a board after it was won elsewhere are kept', async () => {
	const { a, b } = await twoCopies('daily');
	win(a);
	a.persist();
	b.refresh();
	move(b);
	b.persist();
	a.refresh();
	a.persist();
	assert.equal(storedBoard('daily'), board(b));
	assert.equal(a.profile.stats.dailySolved, 1);
	assert.ok(a.session.result, 'the copy that won still shows its result');
});

test('a game finished here starts afresh before the end is stored, also after an undone move', async () => {
	for (const undo of [false, true]) {
		for (const mode of modes) {
			localStorage.removeItem(STORAGE_KEY);
			const copy = await openCopy();
			starts[mode](copy);
			await settle();
			move(copy, undo ? 1 : 0);
			copy.persist();
			if (undo) copy.game.undo();
			win(copy);
			starts[mode](copy);
			await settle();
			assert.equal(copy.game.won, false);
			assert.deepEqual(copy.game.history, [], `${mode} starts from the deal`);
		}
	}
});

test("a change is newer than what it changed even after the device's clock is set back", async () => {
	const { a, b } = await twoCopies('level');
	move(a);
	a.persist();
	b.refresh();
	now -= 86_400_000;
	move(b);
	b.persist();
	a.tick();
	a.persist();
	assert.equal(storedBoard(), board(b));
	win(a);
	a.persist();
	b.tick();
	b.persist();
	assert.ok(!storedGame()?.game);
});

/** @type {[string, (copy: Copy) => void, (copy: Copy) => void][]} */
const pairs = [
	['the Daily keeps an unfinished level', starts.level, starts.daily],
	['a level keeps an unfinished Daily', starts.daily, starts.level],
	['a Zen game keeps an unfinished level', starts.level, starts.zen],
	['a level keeps an unfinished Zen game', starts.zen, starts.level],
	['the Daily keeps an unfinished Zen game', starts.zen, starts.daily]
];

for (const [name, first, second] of pairs) {
	test(`starting ${name}, also when it is played, won, and reopened`, async () => {
		const copy = await openCopy();
		first(copy);
		await settle();
		move(copy);
		copy.tick(7);
		const shown = board(copy);
		second(copy);
		await settle();
		move(copy);
		copy.persist();
		const other = board(copy);
		// Both are there after a reload, in either order.
		const later = await openCopy();
		second(later);
		assert.equal(later.session.loading, false);
		assert.equal(board(later), other);
		first(later);
		assert.equal(later.session.loading, false);
		assert.equal(board(later), shown);
		assert.equal(later.game.seconds, 7);
		// Winning one leaves the other.
		second(later);
		win(later);
		later.persist();
		const last = await openCopy();
		first(last);
		assert.equal(last.session.loading, false);
		assert.equal(board(last), shown);
		second(last);
		await settle();
		assert.deepEqual(last.game.history, [], 'the finished one starts from the deal');
	});
}

test('a level and a Daily played in two copies at once are both kept', async () => {
	for (const firstStored of ['a', 'b']) {
		localStorage.removeItem(STORAGE_KEY);
		const { a, b } = await twoCopies('level');
		move(a);
		b.startDaily();
		await settle();
		move(b);
		move(b);
		move(a);
		for (const copy of firstStored === 'a' ? [a, b] : [b, a]) copy.persist();
		announce();
		const [level, daily] = [board(a), board(b)];
		// Each board is still its own copy's to play and save.
		a.tick(3);
		b.tick(5);
		a.persist();
		b.persist();
		const later = await openCopy();
		later.startLevel(6);
		assert.equal(board(later), level);
		assert.equal(later.game.seconds, 3);
		later.startDaily();
		assert.equal(board(later), daily);
		assert.equal(later.game.seconds, 5);
	}
});

test('a Daily dealt here right after a level move does not outrank moves made in it elsewhere', async () => {
	const { a, b } = await twoCopies('level');
	b.startDaily();
	await settle();
	move(b);
	move(a);
	a.startDaily();
	await settle();
	b.persist();
	a.persist();
	assert.equal(board(a), board(b));
	const later = await openCopy();
	later.startDaily();
	assert.equal(board(later), board(b));
});

test('starting another level asks first only when one has moves to lose', async () => {
	const copy = await openCopy();
	copy.profile.unlocked = 6;
	assert.equal(copy.levelReplacedBy(3), 0, 'nothing is saved');
	copy.startLevel(6);
	await settle();
	assert.equal(copy.levelReplacedBy(3), 0, 'no move was made yet');
	move(copy);
	assert.equal(copy.levelReplacedBy(3), 6);
	assert.equal(copy.levelReplacedBy(6), 0, 'the same level continues');
	copy.startDaily();
	await settle();
	move(copy);
	assert.equal(copy.levelReplacedBy(3), 6, 'the Daily is not the level');
	copy.startLevel(6);
	win(copy);
	assert.equal(copy.levelReplacedBy(3), 0, 'it is finished');
});

test('a tube bought for a level counts as progress in it, also with no moves', async () => {
	const copy = await openCopy();
	copy.profile.unlocked = 6;
	copy.profile.tubes = 1;
	copy.startLevel(6);
	await settle();
	assert.equal(copy.addTube(), 'ok');
	copy.game.restart();
	assert.equal(copy.game.moves, 0);
	assert.equal(copy.levelReplacedBy(3), 6);
	copy.persist();
	const { tubesAdded, ...fresh } = storedGame().game;
	oldVersionSaves({
		mode: 'level',
		level: 6,
		game: { ...fresh, tubesAdded: 0, tubes: fresh.start }
	});
	copy.refresh();
	assert.equal(storedGame().game.tubesAdded, 0);
	assert.equal(copy.game.tubesAdded, tubesAdded, 'a board only dealt does not take it either');
});

test('a level saved in the wrong field is not asked about', async () => {
	const copy = await openCopy();
	copy.profile.unlocked = 6;
	copy.profile.savedDaily = { mode: 'level', level: 6, game: { moves: 3 } };
	assert.equal(copy.levelReplacedBy(3), 0);
});

/**
 * Storage as a version with one slot for every mode leaves it.
 * @param {keyof typeof starts} mode
 * @param {'live' | 'numbered'} version from before saves had a revision, or since
 */
async function oneSlotSave(mode, version) {
	const copy = await openCopy();
	starts[mode](copy);
	await settle();
	move(copy);
	copy.tick(12);
	copy.persist();
	const { savedDaily, savedZen, ...rest } = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
	const saved = { ...(savedDaily ?? savedZen ?? rest.saved) };
	if (version === 'live') {
		delete saved.revision;
		delete saved.attempt;
	}
	localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...rest, saved }));
	return board(copy);
}

for (const version of /** @type {const} */ (['live', 'numbered'])) {
	for (const mode of modes) {
		test(`an unfinished ${mode} game saved by the ${version} one-slot version carries over`, async () => {
			const shown = await oneSlotSave(mode, version);
			const a = await openCopy();
			// Starting every other mode first does not cost it.
			for (const other of modes) if (other !== mode) starts[other](a);
			await settle();
			a.persist();
			const b = await openCopy();
			for (const copy of [a, b]) {
				starts[mode](copy);
				assert.equal(copy.session.loading, false);
				assert.equal(board(copy), shown);
				assert.equal(copy.game.seconds, 12);
			}
		});
	}
}

test('an old version that plays the Daily over a level does not take the level from a copy left open', async () => {
	for (const seen of [true, false]) {
		localStorage.removeItem(STORAGE_KEY);
		const a = await openCopy();
		a.startLevel(6);
		await settle();
		move(a);
		a.persist();
		const level = board(a);
		// The old version starts the Daily, which there takes the level's place, plays, and wins.
		const old = await openCopy();
		old.startDaily();
		await settle();
		move(old);
		oldVersionSaves({
			mode: 'daily',
			date: old.session.date,
			seed: old.session.seed,
			game: JSON.parse(JSON.stringify(old.game.snapshot()))
		});
		if (seen) {
			a.refresh();
			assert.equal(board(a), level);
			a.startDaily();
			assert.equal(board(a), board(old));
		}
		win(old);
		const { daily, stats } = old.profile;
		oldVersionSaves(null, { daily, stats });
		a.refresh();
		a.persist();
		const later = await openCopy();
		later.startLevel(6);
		assert.equal(later.session.loading, false);
		assert.equal(board(later), level);
		assert.ok(!storedGame('daily')?.game);
	}
});

test('a Daily finished here and played again in an old version is taken up here', async () => {
	const a = await openCopy();
	a.startDaily();
	await settle();
	win(a);
	a.persist();
	const old = await openCopy();
	/** @param {'level' | 'daily'} mode */
	const saveOld = (mode) =>
		oldVersionSaves({
			mode,
			level: 6,
			date: old.session.date,
			seed: old.session.seed,
			game: JSON.parse(JSON.stringify(old.game.snapshot()))
		});
	old.startLevel(6);
	await settle();
	saveOld('level');
	a.refresh();
	old.startDaily();
	await settle();
	move(old);
	saveOld('daily');
	a.refresh();
	a.startDaily();
	assert.equal(a.session.loading, false);
	assert.equal(board(a), board(old));
});

test('a game an old version dropped outlives a save by a copy opened after that', async () => {
	const a = await openCopy();
	a.startLevel(6);
	await settle();
	move(a);
	a.persist();
	const level = board(a);
	const old = await openCopy();
	old.startDaily();
	await settle();
	oldVersionSaves({
		mode: 'daily',
		date: old.session.date,
		seed: old.session.seed,
		game: JSON.parse(JSON.stringify(old.game.snapshot()))
	});
	a.refresh();
	// The old tab reloads into this version before the first copy has saved anything.
	const later = await openCopy();
	later.startDaily();
	await settle();
	move(later);
	later.persist();
	assert.equal(storedGame(), null);
	a.refresh();
	a.persist();
	assert.equal(storedBoard('level'), level);
	assert.equal(storedBoard('daily'), board(later));
});

test('a level finished in an old version stays finished here after it deals the next one', async () => {
	const { a, b: old } = await twoCopies('level');
	move(a);
	a.persist();
	old.refresh();
	win(old);
	const { stars, best, stats, unlocked } = old.profile;
	old.startLevel(7);
	await settle();
	const next = JSON.parse(JSON.stringify(old.game.snapshot()));
	oldVersionSaves({ mode: 'level', level: 7, game: next }, { stars, best, stats, unlocked });
	a.refresh();
	assert.equal(/** @type {any} */ (a.profile.saved).level, 7);
	assert.equal(a.levelReplacedBy(5), 0);
});

test('an old version that only deals a puzzle does not cost the moves made in it here', async () => {
	for (const mode of modes) {
		localStorage.removeItem(STORAGE_KEY);
		const { a } = await twoCopies(mode);
		move(a);
		a.persist();
		const shown = board(a);
		// It knows one game, so it deals this puzzle afresh once it has played another.
		const { game, ...rest } = storedGame(mode);
		const fresh = { ...game, tubes: game.start, history: [], moves: 0, seconds: 0 };
		// The version that numbers saves gives a deal its own attempt and a high revision.
		for (const numbers of [{}, { attempt: 'dealt', revision: Date.now() + 1000 }]) {
			oldVersionSaves({ ...rest, game: fresh }, {}, numbers);
			a.refresh();
			assert.equal(board(a), shown);
			a.persist();
			assert.equal(storedBoard(mode), shown);
		}
	}
});

test('a move made in an old version counts after that version saved only its clock', async () => {
	for (const mode of modes) {
		localStorage.removeItem(STORAGE_KEY);
		const { a, b: old } = await twoCopies(mode);
		move(a);
		a.persist();
		old.refresh();
		const puzzle = storedGame(mode);
		const saveOld = () =>
			oldVersionSaves({ ...puzzle, game: JSON.parse(JSON.stringify(old.game.snapshot())) });
		old.game.seconds += 5;
		saveOld();
		a.refresh();
		assert.equal(a.game.seconds, old.game.seconds);
		move(old);
		saveOld();
		a.refresh();
		assert.equal(board(a), board(old), mode);
	}
});

test('an old version that wins the level does not take the Daily from a copy left open', async () => {
	const { a, b: old } = await twoCopies('level');
	a.startDaily();
	await settle();
	move(a);
	a.persist();
	const daily = board(a);
	move(old);
	win(old);
	const { stars, best, stats } = old.profile;
	oldVersionSaves(null, { stars, best, stats });
	a.refresh();
	assert.equal(board(a), daily);
	a.persist();
	assert.ok(!storedGame()?.game);
	assert.equal(storedBoard('daily'), daily);
});

const specs = {
	level: () => levelSpec(6),
	daily: (/** @type {Copy} */ copy) => dailySpec(copy.session.date),
	zen: () => ZEN_PRESETS.easy.spec
};

/**
 * Stores `saved` as a copy still running the version from before revisions does. That version has
 * one slot for every mode and drops the fields it does not know.
 * @param {any} saved
 * @param {object} [records] what else it changed
 * @param {object} [numbers] the attempt and revision, from a version that has those but one slot
 */
function oldVersionSaves(saved, records, numbers) {
	const profile = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
	delete profile.savedDaily;
	delete profile.savedZen;
	Object.assign(profile, records);
	profile.saved = saved && { ...saved };
	delete profile.saved?.revision;
	delete profile.saved?.attempt;
	if (saved) Object.assign(profile.saved, numbers);
	localStorage.setItem(STORAGE_KEY, JSON.stringify(profile));
}

for (const mode of modes) {
	test(`a ${mode} game saved before revisions resumes, plays on, and reaches other copies`, async () => {
		const first = await openCopy();
		starts[mode](first);
		await settle();
		move(first);
		first.tick(30);
		first.persist();
		oldVersionSaves(storedGame(mode));

		const [a, b] = [await openCopy(), await openCopy()];
		for (const copy of [a, b]) {
			starts[mode](copy);
			assert.equal(board(copy), board(first));
			assert.equal(copy.game.seconds, 30);
		}
		a.tick(4);
		a.persist();
		b.tick();
		move(b);
		b.persist();
		a.refresh();
		assert.equal(board(a), board(b));
		assert.equal(storedGame(mode).game.seconds, 34);
		win(a);
		a.persist();
		b.tick();
		b.persist();
		assert.ok(!storedGame(mode)?.game);
	});

	test(`a ${mode} game open in an old version and a new one follows the last play in either`, async () => {
		const { a, b: old } = await twoCopies(mode);
		move(a);
		a.persist();
		const spec = specs[mode](a);

		// The old version resumed that save: its clock alone changes nothing here.
		assert.ok(old.game.restore(storedGame(mode).game, spec));
		oldVersionSaves({ ...storedGame(mode), game: { ...storedGame(mode).game, seconds: 9 } });
		a.refresh();
		assert.equal(board(a), board(old));
		assert.equal(a.game.seconds, 9);
		a.persist();
		assert.ok(storedGame(mode).revision, 'the save keeps its revision');

		// A move there reaches this copy, and a move here after it is the newer one.
		const theirs = storedGame(mode);
		move(old);
		oldVersionSaves({ ...theirs, game: JSON.parse(JSON.stringify(old.game.snapshot())) });
		a.refresh();
		assert.equal(board(a), board(old));
		move(a);
		a.persist();
		assert.equal(storedBoard(mode), board(a));

		// So does a win there, which the clock here does not undo.
		win(old);
		const { stars, best, daily, stats } = old.profile;
		oldVersionSaves(null, { stars, best, daily, stats });
		a.refresh();
		a.tick();
		a.persist();
		assert.ok(!storedGame(mode)?.game);
	});
}
