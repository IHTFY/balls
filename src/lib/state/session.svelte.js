// Starts puzzles in each mode, pays out rewards, and saves unfinished games.
import {
	blitzSpec,
	chapterName,
	chapterOf,
	dailySeed,
	dailySpec,
	levelSeed,
	levelSpec,
	nextLevel,
	ZEN_PRESETS
} from '../game/levels.js';
import {
	dateKey,
	dayAfter,
	hasProgress,
	isNextDay,
	revisionOf,
	SAVE_SLOTS,
	slotOf
} from '../game/profile.js';
import { MAX_ADDED_TUBES } from '../game/rules.js';
import { dailyCoins, levelCoins, MAX_SCORE, rankFor, scoreFor, starsFor } from '../game/scoring.js';
import { countDaily, streakOn } from '../game/streak.js';
import { generate, search } from '../puzzles.js';
import { Game } from './game.svelte.js';
import {
	checkAchievements,
	earn,
	profile,
	refresh,
	saveGame,
	spend,
	whenSavedGameReplaced
} from './profile.svelte.js';

/** @typedef {'level' | 'daily' | 'zen' | 'blitz'} Mode */
/** @typedef {import('../game/generator.js').PuzzleSpec & { boss?: boolean }} Spec */

export const HINT_PRICE = 25;
export const TUBE_PRICE = 100;
const BLITZ_SECONDS = 90;

/**
 * @typedef {object} Result
 * @property {Mode} mode
 * @property {string} title
 * @property {number} colors
 * @property {number} capacity balls per tube
 * @property {number} stars
 * @property {number} previousStars
 * @property {number} moves
 * @property {number} par
 * @property {number} seconds
 * @property {{ label: string, points: number }[]} lines
 * @property {number} score
 * @property {number} coins
 * @property {boolean} newBest
 * @property {ReturnType<typeof rankFor>} rankBefore
 * @property {ReturnType<typeof rankFor>} rankAfter
 * @property {import('../game/achievements.js').Achievement[]} trophies earned by this game
 * @property {string} [date] the daily's day, YYYY-MM-DD
 * @property {number} [streak]
 * @property {number} [solved] blitz puzzles solved
 * @property {number} ended when the game ended (ms since epoch); names this game over
 */

export const game = new Game(() => profile.settings);

export const session = $state({
	/** @type {Mode} */
	mode: 'level',
	level: 1,
	date: '',
	/** @type {keyof typeof ZEN_PRESETS} */
	preset: 'easy',
	seed: 0,
	colors: 0,
	boss: false,
	mystery: false,
	loading: false,
	hintBusy: false,
	/** @type {Result | null} */
	result: null,
	/** when the last game in this tab ended (ms since epoch), 0 before the first */
	lastEnded: 0,
	blitz: { left: 0, solved: 0, score: 0, over: false, lastGain: 0 }
});

let token = 0;
let boardToken = -1;
let finishedToken = -1;
let hintEpoch = 0;
/**
 * Set when another open copy's save replaced this copy's game and this copy could not take it
 * up. Its clock then stops saving, so a board nobody plays here does not overwrite that save.
 */
let yielded = false;
/**
 * Names this play of the puzzle, from the deal to the win. None for one resumed from a save made
 * before attempts were named.
 * @type {string | undefined}
 */
let attempt;
/** @type {Promise<import('../puzzles.js').Puzzle> | null} */
let upcoming = null;

/** The game saved for the mode in play. @returns {any} */
const savedHere = () => profile[slotOf(session.mode)];

const randomSeed = () => Math.floor(Math.random() * 2 ** 32);

/**
 * @param {Mode} mode
 * @param {Spec} spec
 * @param {number} seed
 * @param {object} [options]
 * @param {Promise<import('../puzzles.js').Puzzle>} [options.ready] a puzzle already being generated
 * @param {(saved: any) => boolean} [options.matches] which saved game to take up instead, when
 *   another open copy saves one of this puzzle while it is being generated
 */
async function begin(mode, spec, seed, { ready, matches } = {}) {
	const mine = ++token;
	cancelHint();
	session.mode = mode;
	const known = revisionOf(savedHere());
	session.seed = seed;
	session.colors = spec.colors;
	session.boss = !!spec.boss;
	session.mystery = !!spec.mystery;
	session.result = null;
	session.loading = true;
	const puzzle = await (ready ?? generate(spec, seed));
	if (mine !== token) return;
	// Another open copy may have saved a game meanwhile, its event not yet arrived.
	refresh(matches);
	if (matches && resume(matches, spec, seed)) return;
	deal(puzzle.tubes, puzzle.capacity, puzzle.par, puzzle.mystery);
	// A game another open copy played on meanwhile stays saved until a move is made here.
	const saved = savedHere();
	if (mode !== 'blitz' && revisionOf(saved) !== known && hasProgress(saved)) yielded = true;
	else save(0);
}

/**
 * Puts a board on the table from its deal, as a new attempt at the puzzle.
 * @param {Parameters<Game['load']>} board
 */
function deal(...board) {
	game.load(...board);
	attempt = randomSeed().toString(36);
	boardToken = token;
	yielded = false;
	session.loading = false;
}

/**
 * Picks up a saved game for the same puzzle when there is one.
 * A damaged seed falls back to the puzzle's own. The color count comes from the board, and
 * the boss and mystery flags from the puzzle, never from the save, since they feed rewards.
 * @param {(saved: any) => boolean} matches
 * @param {Spec} spec the puzzle the save is for
 * @param {number} seed the puzzle's seed
 */
function resume(matches, spec, seed) {
	const saved = savedHere();
	if (!saved || !matches(saved)) return false;
	if (!game.restore($state.snapshot(saved.game), spec)) return false;
	token++;
	cancelHint();
	yielded = false;
	attempt = typeof saved.attempt === 'string' ? saved.attempt : undefined;
	Object.assign(session, {
		seed: Number.isInteger(saved.seed) && saved.seed >= 0 ? saved.seed : seed,
		colors: new Set(game.start.flat().map((ball) => ball.color)).size,
		boss: !!spec.boss,
		mystery: !!spec.mystery,
		result: null,
		loading: false
	});
	boardToken = token;
	return true;
}

/**
 * The puzzle a level, daily, or Zen session names: which saved game is its own, its spec, and
 * its seed. Blitz games are never saved, so callers handle Blitz themselves.
 */
function puzzle() {
	const { mode, level, date, preset } = session;
	if (mode === 'level')
		return {
			matches: (/** @type {any} */ s) => s.mode === 'level' && s.level === level,
			spec: levelSpec(level),
			seed: levelSeed(level)
		};
	if (mode === 'daily')
		return {
			matches: (/** @type {any} */ s) => s.mode === 'daily' && s.date === date,
			spec: dailySpec(date),
			seed: dailySeed(date)
		};
	return {
		matches: (/** @type {any} */ s) => s.mode === 'zen' && s.preset === preset,
		spec: ZEN_PRESETS[preset].spec,
		seed: randomSeed()
	};
}

/** Takes up the saved game of the puzzle the session names, or deals the puzzle. */
function resumeOrDeal() {
	const { matches, spec, seed } = puzzle();
	// The board still shown is on its way out, so a newer save must not go to it.
	session.loading = true;
	refresh(matches);
	if (!resume(matches, spec, seed)) begin(session.mode, spec, seed, { matches });
}

/** @param {number} level */
export function startLevel(level) {
	session.level = level;
	session.mode = 'level';
	resumeOrDeal();
}

export function startDaily() {
	session.date = dateKey();
	session.mode = 'daily';
	resumeOrDeal();
}

/** @param {keyof typeof ZEN_PRESETS} preset */
export function startZen(preset, fresh = false) {
	session.preset = preset;
	session.mode = 'zen';
	if (fresh) begin('zen', ZEN_PRESETS[preset].spec, randomSeed());
	else resumeOrDeal();
}

/**
 * Another open copy's saved game replaced this copy's. When it is a save of the puzzle in play
 * here, the board here takes it up, undo history and clock included, since it is newer than
 * what this copy shows; a Zen save is the same puzzle only with the same seed. A save that only
 * ran the clock on in the other copy moves the clock here on to match. Otherwise, or when the
 * save fails its checks, this copy keeps its board and the save, and no longer saves its board
 * on its own.
 */
whenSavedGameReplaced((slot, clockOnly) => {
	if (session.mode === 'blitz' || slot !== slotOf(session.mode)) return;
	if (session.loading || session.result || game.won) return;
	if (!game.start.length) return;
	const { matches, spec, seed } = puzzle();
	const ours = (/** @type {any} */ s) =>
		matches(s) && (session.mode !== 'zen' || s.seed === session.seed);
	if (clockOnly) {
		const seconds = savedHere().game?.seconds;
		if (!yielded && Number.isInteger(seconds)) game.seconds = seconds;
	} else {
		yielded = !resume(ours, spec, seed);
		// The hint would be saved over the game that was just taken in.
		if (yielded) cancelHint();
	}
});

/** Whether another open copy's game is the saved one, so only the player may move balls here. */
export const hasYielded = () => yielded;

export function startBlitz() {
	session.blitz = { left: BLITZ_SECONDS, solved: 0, score: 0, over: false, lastGain: 0 };
	upcoming = null;
	begin('blitz', blitzSpec(0), randomSeed());
}

/** Plays the same puzzle again from the start. */
export function replay() {
	if (session.mode === 'blitz') return startBlitz();
	token++;
	cancelHint();
	session.result = null;
	deal(
		game.start.map((t) => t.map((b) => b.color)),
		game.capacity,
		game.par,
		session.mystery
	);
	save(0);
}

/** The next puzzle in the current mode. */
export function next() {
	if (session.mode === 'level') startLevel(nextLevel(session.level));
	else if (session.mode === 'zen') startZen(session.preset, true);
	else if (session.mode === 'blitz') startBlitz();
}

export const title = () => {
	if (session.mode === 'level') return `Level ${session.level}`;
	if (session.mode === 'daily') return 'Daily Challenge';
	if (session.mode === 'zen') return `Zen · ${ZEN_PRESETS[session.preset].label}`;
	return 'Blitz';
};

export const subtitle = () =>
	session.mode === 'level'
		? chapterName(chapterOf(session.level))
		: session.mode === 'daily'
			? session.date
			: '';

/**
 * Saves a change to the game in progress so closing the app never loses it.
 * @param {number} [changed] when the player made it; 0 for a board just dealt (see saveGame)
 */
export function save(changed) {
	if (session.mode === 'blitz' || game.won || session.loading) return;
	const { mode, level, date, preset, seed, colors, boss, mystery } = session;
	saveGame(
		{ mode, level, date, preset, seed, colors, boss, mystery, attempt, game: game.snapshot() },
		changed
	);
	yielded = false;
}

/**
 * Whether a started game is saved that matches, such as one for a given level.
 * @param {(saved: any) => boolean} matches
 */
export const hasSave = (matches) =>
	SAVE_SLOTS.some((slot) => {
		const s = /** @type {any} */ (profile[slot]);
		return hasProgress(s) && matches(s);
	});

/**
 * The level with a started game saved, or 0 when there is none. A damaged save can name a level
 * the player cannot open, which does not count.
 * @returns {number}
 */
export function unfinishedLevel() {
	const s = /** @type {any} */ (profile.saved);
	const open = Number.isInteger(s?.level) && s.level >= 1 && s.level <= profile.unlocked;
	return open && s.mode === 'level' && hasProgress(s) ? s.level : 0;
}

/**
 * The unfinished level that starting `level` would replace, or 0 when there is none.
 * @param {number} level
 */
export function levelReplacedBy(level) {
	const unfinished = unfinishedLevel();
	return unfinished === level ? 0 : unfinished;
}

/** @param {number} [seconds] whole seconds of active play since the previous tick */
export function tick(seconds = 1) {
	if (session.loading || game.won || session.result) return;
	if (session.mode === 'blitz') {
		if (session.blitz.over) return;
		seconds = Math.min(seconds, session.blitz.left);
	}
	game.seconds += seconds;
	profile.stats.seconds += seconds;
	if (session.mode !== 'blitz') {
		// The clock runs on under the same revision: a copy that is only open changes nothing.
		const saved = savedHere();
		if (!yielded && saved?.game) saved.game.seconds = game.seconds;
		return;
	}
	session.blitz.left -= seconds;
	if (session.blitz.left <= 0) endBlitz();
}

function baseResult() {
	return {
		colors: session.colors,
		capacity: game.capacity,
		moves: game.moves,
		par: game.par,
		seconds: game.seconds,
		bestCombo: game.bestCombo,
		undos: game.undos,
		hints: game.hintsUsed,
		boss: session.boss,
		mystery: session.mystery
	};
}

/**
 * Records a solved puzzle and prepares the results screen.
 * @param {number} [version] the position that emitted the win
 */
export function finish(version = game.version) {
	if (
		session.loading ||
		boardToken !== token ||
		finishedToken === token ||
		version !== game.version ||
		!game.won
	)
		return;
	finishedToken = token;
	const r = baseResult();
	const stats = profile.stats;
	const stars = starsFor(r.moves, r.par);
	stats.solved++;
	stats.moves += r.moves;
	stats.bestCombo = Math.max(stats.bestCombo, r.bestCombo);
	if (r.colors >= 5 && (!stats.fastest || r.seconds < stats.fastest)) stats.fastest = r.seconds;
	if (!r.undos && !r.hints) stats.flawless++;
	if (r.mystery) stats.mysterySolved++;
	if (stars === 3) stats.perfect++;
	if (r.moves < r.par) stats.underPar++;

	if (session.mode === 'blitz') return blitzSolved(r);

	const { lines, total } = scoreFor(r);
	const rankBefore = rankFor(profile.score);
	if (Number.isFinite(total)) profile.score = Math.min(MAX_SCORE, profile.score + total);
	let coins = 0;
	let previousStars = 0;
	let newBest = false;
	/** @type {number | undefined} */
	let streak;

	if (session.mode === 'level') {
		const key = String(session.level);
		previousStars = profile.stars[key] ?? 0;
		coins = levelCoins(stars, previousStars, session.boss);
		profile.stars[key] = Math.max(previousStars, stars);
		newBest = !profile.best[key] || r.moves < profile.best[key];
		if (newBest) profile.best[key] = r.moves;
		profile.unlocked = Math.max(profile.unlocked, nextLevel(session.level));
		if (session.boss) stats.bossesBeaten++;
	} else if (session.mode === 'daily') {
		const today = session.date;
		const before = profile.daily.done[today];
		previousStars = before?.stars ?? 0;
		if (!before) {
			const d = profile.daily;
			countDaily(d, today);
			coins = dailyCoins(d.streak);
			stats.dailySolved++;
		}
		newBest = !before || r.moves < before.moves;
		if (newBest) profile.daily.done[today] = { moves: r.moves, stars, seconds: r.seconds };
		streak = streakOn(profile.daily, today);
	} else {
		coins = 5 + r.colors;
		stats.zenSolved++;
	}

	earn(coins);
	// Once another copy's save has replaced this game, that save is not this win's to clear. Its
	// event may not have arrived yet.
	refresh();
	const saved = savedHere();
	const replaced = saved?.game && !(puzzle().matches(saved) && saved.attempt === attempt);
	if (!yielded && !replaced) saveGame({ mode: session.mode, attempt });
	const trophies = checkAchievements(true);
	session.result = {
		mode: session.mode,
		title: title(),
		colors: r.colors,
		capacity: r.capacity,
		stars,
		previousStars,
		moves: r.moves,
		par: r.par,
		seconds: r.seconds,
		lines,
		score: total,
		coins,
		newBest,
		rankBefore,
		rankAfter: rankFor(profile.score),
		trophies,
		...(streak === undefined ? {} : { streak, date: session.date }),
		ended: Date.now()
	};
	session.lastEnded = session.result.ended;
}

/** @param {ReturnType<typeof baseResult>} r */
function blitzSolved(r) {
	const b = session.blitz;
	const gain = scoreFor(r).total;
	b.score += gain;
	b.lastGain = gain;
	b.solved++;
	b.left += 6 + r.colors;
	const spec = blitzSpec(b.solved);
	const seed = randomSeed();
	// A short pause lets the win celebration play before the next board drops in.
	const ready = upcoming ?? generate(spec, seed);
	upcoming = null;
	const mine = token;
	setTimeout(() => {
		if (mine !== token || session.mode !== 'blitz' || b !== session.blitz || b.over) return;
		const loading = begin('blitz', spec, seed, { ready });
		const nextToken = token;
		loading.then(() => {
			if (nextToken !== token || b !== session.blitz || b.over) return;
			upcoming = generate(blitzSpec(b.solved + 1), randomSeed());
		});
	}, 900);
}

function endBlitz() {
	const b = session.blitz;
	b.over = true;
	b.left = 0;
	const stats = profile.stats;
	stats.blitzRuns++;
	const newBest = b.score > stats.blitzBest;
	stats.blitzBest = Math.max(stats.blitzBest, b.score);
	stats.blitzMostSolved = Math.max(stats.blitzMostSolved, b.solved);
	const rankBefore = rankFor(profile.score);
	profile.score = Math.min(MAX_SCORE, profile.score + b.score);
	const coins = Math.floor(b.score / 150);
	earn(coins);
	const trophies = checkAchievements(true);
	session.result = {
		mode: 'blitz',
		title: 'Time!',
		colors: 0,
		capacity: 0,
		stars: 0,
		previousStars: 0,
		moves: 0,
		par: 0,
		seconds: 0,
		lines: [],
		score: b.score,
		coins,
		newBest,
		rankBefore,
		rankAfter: rankFor(profile.score),
		trophies,
		solved: b.solved,
		ended: Date.now()
	};
	session.lastEnded = session.result.ended;
}

/**
 * Shows the next move of a solution from the current position.
 * @returns {Promise<'ok' | 'empty' | 'deadEnd' | 'busy' | 'unknown'>}
 */
export async function requestHint() {
	if (session.hintBusy || game.won || session.loading) return 'busy';
	if (profile.hints <= 0 && profile.coins < HINT_PRICE) return 'empty';
	const withStock = profile.hints > 0;
	session.hintBusy = true;
	const mine = token;
	const epoch = hintEpoch;
	const version = game.version;
	/** @type {Awaited<ReturnType<typeof search>>} */
	let result;
	try {
		result = await search(game.colorTubes, game.capacity, { weight: 1.5, maxNodes: 80_000 });
	} finally {
		// A canceled or superseded search must not unlock the next one's button.
		if (mine === token && epoch === hintEpoch) session.hintBusy = false;
	}
	// Another open copy may have saved a different puzzle meanwhile, its event not yet arrived.
	refresh();
	// A board left or changed while searching shows nothing, so nothing is charged.
	if (mine !== token || epoch !== hintEpoch || version !== game.version) return 'busy';
	if (result.status === 'solved' && result.moves.length) {
		// Only the payment offered at the tap is charged, and only for a hint that is shown.
		// Another open copy may have used it meanwhile.
		if (withStock) {
			if (profile.hints <= 0) return 'empty';
			profile.hints--;
		} else if (!spend(HINT_PRICE)) return 'empty';
		const [from, to] = result.moves[0];
		game.selected = -1;
		game.hint = { from, to };
		game.hintsUsed++;
		profile.stats.hintsUsed++;
		save();
		return 'ok';
	}
	if (result.status === 'unsolvable') {
		game.deadEnd = true;
		return 'deadEnd';
	}
	return 'unknown';
}

/** Drops a hint still being searched for, as when the player leaves the puzzle screen. */
export function cancelHint() {
	hintEpoch++;
	session.hintBusy = false;
}

/** @returns {'ok' | 'empty' | 'max'} */
export function addTube() {
	if (game.tubesAdded >= MAX_ADDED_TUBES || game.won) return 'max';
	if (profile.tubes > 0) profile.tubes--;
	else if (!spend(TUBE_PRICE)) return 'empty';
	game.addTube();
	profile.stats.tubesAdded++;
	save();
	return 'ok';
}

/** Warns early when the position can no longer be solved. */
export function checkDeadEnd() {
	// The solver sees hidden balls, so a warning would give away what they are.
	if (!profile.settings.deadEnd || game.won || game.hasHidden) return;
	const version = game.version;
	search(game.colorTubes, game.capacity, { weight: 2, maxNodes: 15_000 }).then((r) => {
		if (version === game.version && r.status === 'unsolvable') game.deadEnd = true;
	});
}

/**
 * With auto-finish on, finds a win from the current position that only drops
 * balls onto matching ones, never into an empty tube.
 * @returns {Promise<[number, number][] | null>} single-ball moves, or null
 */
export async function findFinish() {
	// As with dead-end warnings, the solver must not act on hidden balls.
	if (!profile.settings.autoFinish || game.won || game.hasHidden) return null;
	const version = game.version;
	const r = await search(game.colorTubes, game.capacity, {
		merges: true,
		weight: 1,
		maxNodes: 3000
	});
	return version === game.version && r.status === 'solved' ? r.moves : null;
}

/** Daily gift rewards for days 1–7 of a login streak. */
export const GIFTS = [
	{ coins: 30 },
	{ hints: 1 },
	{ coins: 50 },
	{ tubes: 1 },
	{ coins: 80 },
	{ hints: 2 },
	{ coins: 150, tubes: 1 }
];

/** @param {string} [today] the date key to check, for a screen that keeps its own */
export const giftReady = (today = dateKey()) =>
	profile.gift.last !== today && profile.gift.last !== dayAfter(today);

/** The gift streak day (1–7) that claiming today would pay. */
export function giftDay() {
	const { last, streak } = profile.gift;
	const continues = last && isNextDay(last, dateKey());
	return continues ? (streak % GIFTS.length) + 1 : 1;
}

export function claimGift() {
	if (!giftReady()) return null;
	const day = giftDay();
	const gift = GIFTS[day - 1];
	profile.gift = { last: dateKey(), streak: day };
	if (gift.coins) earn(gift.coins);
	if (gift.hints) profile.hints += gift.hints;
	if (gift.tubes) profile.tubes += gift.tubes;
	checkAchievements();
	return gift;
}
