// The saved player profile, and recovery from missing or damaged saves.
import { SKINS, THEMES } from './cosmetics.js';
import { MAX_LEVEL } from './levels.js';
import { MAX_SCORE } from './scoring.js';

export const STORAGE_KEY = 'balls.profile.v1';

const SETTINGS = {
	sound: true,
	music: true,
	haptics: true,
	symbols: false,
	stacks: false,
	targets: true,
	autoMove: false,
	autoFinish: false,
	deadEnd: true,
	reducedMotion: false
};

const STATS = {
	solved: 0,
	moves: 0,
	undos: 0,
	hintsUsed: 0,
	tubesAdded: 0,
	tubesCompleted: 0,
	perfect: 0,
	flawless: 0,
	underPar: 0,
	bestCombo: 0,
	seconds: 0,
	fastest: 0,
	zenSolved: 0,
	blitzRuns: 0,
	blitzBest: 0,
	blitzMostSolved: 0,
	dailySolved: 0,
	mysterySolved: 0,
	bossesBeaten: 0,
	coinsEarned: 0,
	purchases: 0
};

export const defaultProfile = () => ({
	coins: 100,
	/** Highest level the player may start. */
	unlocked: 1,
	/** @type {Record<string, number>} level → best stars */
	stars: {},
	/** @type {Record<string, number>} level → fewest moves */
	best: {},
	/** Lifetime points, which set the player's rank. */
	score: 0,
	hints: 3,
	tubes: 1,
	owned: ['midnight', 'glossy'],
	theme: 'midnight',
	skin: 'glossy',
	settings: { ...SETTINGS },
	stats: { ...STATS },
	/** @type {Record<string, string>} achievement id → date unlocked */
	achievements: {},
	daily: {
		/** @type {Record<string, { moves: number, stars: number, seconds: number }>} */
		done: {},
		streak: 0,
		best: 0,
		/** @type {string | null} */
		last: null
	},
	gift: {
		/** @type {string | null} */
		last: null,
		streak: 0
	},
	tutorialDone: false,
	/**
	 * @type {unknown} the unfinished level, checked again when resumed. Once it is finished, only
	 * the revision and the attempt that ended it stay (see saveGame), so that open copies can tell
	 * that from a save made before it.
	 */
	saved: null,
	/** @type {unknown} the unfinished Daily, kept the same way */
	savedDaily: null,
	/** @type {unknown} the unfinished Zen game, kept the same way */
	savedZen: null,
	/** How many times progress was reset, so other open copies can tell a reset from a save. */
	resets: 0
});

/** @typedef {ReturnType<typeof defaultProfile>} Profile */

/** @typedef {'saved' | 'savedDaily' | 'savedZen'} SaveSlot */
/**
 * Where the profile keeps each mode's unfinished game, so that starting one mode leaves the
 * others. Levels stay in the field that held every mode's game before, which a cached older
 * version still reads.
 * @type {Map<unknown, SaveSlot>}
 */
const SLOT_OF = new Map([
	['level', 'saved'],
	['daily', 'savedDaily'],
	['zen', 'savedZen']
]);
export const SAVE_SLOTS = [...SLOT_OF.values()];
/**
 * The mode is looked up rather than used as a key, since a damaged save's may not be a string.
 * @param {unknown} mode
 */
export const slotOf = (mode) => SLOT_OF.get(mode) ?? 'saved';
/**
 * Whether the player would lose something with a saved game: moves, or a tube they paid for.
 * @param {any} s
 */
export const hasProgress = (s) => s?.game?.moves > 0 || s?.game?.tubesAdded > 0;

const isRecord = (/** @type {unknown} */ v) =>
	typeof v === 'object' && v !== null && !Array.isArray(v);
const count = (/** @type {unknown} */ v, /** @type {number} */ fallback) =>
	typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : fallback;
const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;
const KNOWN = new Set([...THEMES.map((t) => t.id), ...SKINS.map((s) => s.id)]);

/**
 * @template {Record<string, any>} T
 * @param {T} defaults
 * @param {unknown} raw
 * @param {(value: unknown, fallback: any) => any} check
 * @returns {T}
 */
function fields(defaults, raw, check) {
	const source = isRecord(raw) ? /** @type {Record<string, unknown>} */ (raw) : {};
	/** @type {Record<string, any>} */
	const out = {};
	for (const [key, fallback] of Object.entries(defaults)) out[key] = check(source[key], fallback);
	return /** @type {T} */ (out);
}

/**
 * Keys that are level numbers from 1 to the last level, with values passing `check`.
 * @param {unknown} raw
 * @param {(value: number) => boolean} check
 */
function levelRecord(raw, check) {
	/** @type {Record<string, number>} */
	const out = {};
	if (!isRecord(raw)) return out;
	for (const [key, value] of Object.entries(/** @type {Record<string, unknown>} */ (raw))) {
		const level = /^[1-9]\d*$/.test(key) ? Number(key) : 0;
		if (level >= 1 && level <= MAX_LEVEL && typeof value === 'number' && check(value))
			out[key] = value;
	}
	return out;
}

/**
 * Rebuilds a profile from stored data, keeping every valid value and
 * replacing anything missing or malformed with its default.
 * @param {unknown} raw
 * @returns {Profile}
 */
export function sanitizeProfile(raw) {
	const base = defaultProfile();
	if (!isRecord(raw)) return base;
	const r = /** @type {Record<string, any>} */ (raw);

	const owned = Array.isArray(r.owned)
		? [...new Set([...base.owned, ...r.owned.filter((id) => KNOWN.has(id))])]
		: base.owned;
	const stars = levelRecord(r.stars, (v) => Number.isInteger(v) && v >= 1 && v <= 3);
	const highestCleared = Math.max(0, ...Object.keys(stars).map(Number));

	/** @type {Profile['daily']['done']} */
	const done = {};
	if (isRecord(r.daily?.done)) {
		for (const [key, value] of Object.entries(r.daily.done)) {
			if (!DATE_KEY.test(key) || !isRecord(value)) continue;
			const entry = /** @type {Record<string, unknown>} */ (value);
			const stars = count(entry.stars, 0);
			if (stars < 1 || stars > 3) continue;
			done[key] = { moves: count(entry.moves, 0), stars, seconds: count(entry.seconds, 0) };
		}
	}

	/** @type {Record<string, string>} */
	const achievements = {};
	if (isRecord(r.achievements)) {
		for (const [id, when] of Object.entries(r.achievements))
			if (typeof when === 'string') achievements[id] = when;
	}

	const dateOrNull = (/** @type {unknown} */ v) =>
		typeof v === 'string' && DATE_KEY.test(v) ? v : null;

	return {
		coins: count(r.coins, base.coins),
		unlocked: Math.min(MAX_LEVEL, Math.max(count(r.unlocked, 1), highestCleared + 1)),
		stars,
		best: levelRecord(r.best, (v) => Number.isInteger(v) && v > 0),
		score: Math.min(MAX_SCORE, count(r.score, 0)),
		hints: count(r.hints, base.hints),
		tubes: count(r.tubes, base.tubes),
		owned,
		theme: owned.includes(r.theme) && THEMES.some((t) => t.id === r.theme) ? r.theme : base.theme,
		skin: owned.includes(r.skin) && SKINS.some((s) => s.id === r.skin) ? r.skin : base.skin,
		settings: fields(base.settings, r.settings, (v, d) => (typeof v === 'boolean' ? v : d)),
		stats: fields(base.stats, r.stats, count),
		achievements,
		daily: {
			done,
			streak: count(r.daily?.streak, 0),
			best: count(r.daily?.best, 0),
			last: dateOrNull(r.daily?.last)
		},
		gift: { last: dateOrNull(r.gift?.last), streak: count(r.gift?.streak, 0) },
		tutorialDone: r.tutorialDone === true,
		saved: r.saved ?? null,
		savedDaily: r.savedDaily ?? null,
		savedZen: r.savedZen ?? null,
		resets: count(r.resets, 0)
	};
}

/**
 * The profile with its saved game in its mode's slot. A version from before each mode had its own
 * keeps every mode's game in `saved`, and drops the other slots.
 * @param {Profile} p
 * @returns {Profile}
 */
export function sortSaves(p) {
	const slot = slotOf(/** @type {any} */ (p.saved)?.mode);
	return slot === 'saved' ? p : { ...p, saved: null, [slot]: p.saved };
}

// How one value is settled when two open copies of the game both started from `base`. Every
// rule but the saved game's gives the other copy's value when this copy did not change it.
/** @typedef {(base: any, mine: any, theirs: any) => any} Rule */
const same = (/** @type {unknown} */ a, /** @type {unknown} */ b) =>
	JSON.stringify(a) === JSON.stringify(b);
/** @type {Rule} this copy's value when it changed here */
const kept = (base, mine, theirs) => (same(base, mine) ? theirs : mine);
/** @type {Rule} a count both copies add to or spend from */
const added = (base, mine, theirs) => Math.max(0, theirs + (mine - base));
/** The field that names a saved game's puzzle, by the modes that save. */
const PUZZLE_FIELD = new Map([
	['level', 'level'],
	['daily', 'date'],
	['zen', 'preset']
]);
/**
 * What names a saved game's puzzle. Fields a save carries for other modes are left out. The mode
 * is looked up rather than used as a key, since a damaged save's mode may not be a string.
 * @param {any} s
 */
const puzzleOf = (s) => ({ mode: s.mode, puzzle: s[PUZZLE_FIELD.get(s.mode) ?? ''], seed: s.seed });
/**
 * A saved game with its clock at 0, since the clock runs on in every open copy.
 * @param {any} s
 */
const withoutClock = (s) => (s?.game ? { ...s, game: { ...s.game, seconds: 0 } } : s);
/**
 * Whether two saved games are the same save but for their clocks.
 * @param {unknown} a
 * @param {unknown} b
 */
export const onlyClockRan = (a, b) => same(withoutClock(a), withoutClock(b));
/**
 * When a saved game was last changed (see saveGame), or 0 for one saved before saves said so.
 * @param {any} s
 */
export const revisionOf = (s) => (Number.isSafeInteger(s?.revision) ? s.revision : 0);
/**
 * Whether saved game `a` replaces saved game `b`: the one with the higher revision does. Two
 * copies that reach the same revision settle on the same save: one that ended its game, or else
 * the one whose text sorts last.
 * @param {any} a
 * @param {any} b
 */
const newer = (a, b) => {
	const [x, y] = [a, b].map((s) => [
		revisionOf(s),
		s?.game ? 0 : 1,
		JSON.stringify(withoutClock(s))
	]);
	const i = x.findIndex((value, at) => value !== y[at]);
	return i >= 0 && x[i] > y[i];
};
/** @param {any} s the seconds a saved game's clock shows, when a whole number */
const clockOf = (s) => (Number.isInteger(s.game.seconds) ? s.game.seconds : 0);
/**
 * Saved game `s` with the longer of its own clock and `other`'s when both are of one attempt at
 * one puzzle. Another attempt's clock says nothing about this one.
 * @param {any} s
 * @param {any} other
 */
const withLongerClock = (s, other) =>
	s?.game &&
	other?.game &&
	s.attempt === other.attempt &&
	same(puzzleOf(s), puzzleOf(other)) &&
	clockOf(other) > clockOf(s)
		? { ...s, game: { ...s.game, seconds: clockOf(other) } }
		: s;
/** @param {any} s its puzzle and position, without the clock */
const boardOf = (s) => withoutClock(s && { ...puzzleOf(s), game: s.game });
/** @type {Rule} a saved game: the newer of the two whole, but for the clock */
const savedGame = (base, mine, theirs) => {
	if (revisionOf(theirs))
		return newer(mine, theirs) ? withLongerClock(mine, theirs) : withLongerClock(theirs, mine);
	// Saved without a revision: by an open copy still running a version from before them, which
	// drops the attempt as well, or before that version was replaced.
	if (same(boardOf(base), boardOf(theirs)))
		return withLongerClock(mine, { ...theirs, attempt: base?.attempt });
	// It counts as the one change made since `base`, so it replaces a board just dealt here.
	return revisionOf(mine) > revisionOf(base) + 1 ? mine : theirs;
};
/**
 * Whether the puzzle of saved game `s` was finished between two saves of the profile, as far as
 * its records tell.
 * @param {any} s
 * @param {Profile} before
 * @param {Profile} after
 */
function finishedBetween(s, before, after) {
	const [a, b] = [before, after].map((p) => {
		if (s.mode === 'level') return [p.stars[s.level], p.best[s.level]];
		if (s.mode === 'daily') return p.daily.done[s.date];
		return p.stats.zenSolved;
	});
	return !same(a, b);
}

/**
 * The profile another copy stored, with the saved games it does not know of taken from `base`, the
 * save this copy last read or wrote. A version with one saved game for every mode drops the
 * others, and a copy opened after that never sees them. This version leaves a mark for a game it
 * finished and the older one does not, so an empty slot says its game is over only when that
 * puzzle's record changed too.
 * Of the games it does have, the older version deals a puzzle afresh when it knew of no game, so
 * a board nothing was done on does not replace progress. One it only ran the clock of keeps its
 * revision, so the next move made there counts as one.
 * @param {Profile} base
 * @param {Profile} theirs
 * @param {boolean} oneSlot whether `theirs` is from the version with one saved game
 * @returns {Profile}
 */
export function withKnownSaves(base, theirs, oneSlot) {
	const out = { ...theirs };
	const left = /** @type {any} */ (theirs.saved);
	// What such a version leaves of a game it finished names the attempt but not the mode.
	if (oneSlot && left && !left.game && !left.mode) {
		out.saved = null;
		const slot = SAVE_SLOTS.find(
			(slot) => left.attempt && /** @type {any} */ (base[slot])?.attempt === left.attempt
		);
		if (slot) out[slot] = left;
	}
	for (const slot of SAVE_SLOTS) {
		const known = /** @type {any} */ (base[slot]);
		const read = /** @type {any} */ (out[slot]);
		if (!known || (read && !oneSlot)) continue;
		const over = known.game && finishedBetween(known, base, theirs);
		const dealt =
			read?.game &&
			!hasProgress(read) &&
			hasProgress(known) &&
			!(read.attempt && read.attempt === known.attempt);
		if (!over && (!read || dealt)) out[slot] = known;
		else if (read && !revisionOf(read) && same(boardOf(known), boardOf(read)))
			out[slot] = { ...known, game: read.game };
	}
	return out;
}

/** @type {Rule} the higher of two records */
const highest = (base, mine, theirs) =>
	same(base, mine) ? theirs : Math.max(mine ?? 0, theirs ?? 0);
/** @type {Rule} the lower of two records, where none yet is 0 or missing */
const lowest = (base, mine, theirs) =>
	same(base, mine) ? theirs : mine && theirs ? Math.min(mine, theirs) : mine || theirs;
/** @type {Rule} everything either copy has collected */
const both = (base, mine, theirs) =>
	same(base, mine) ? theirs : [...new Set([...theirs, ...mine])];

/** @type {Record<string, Rule>} stats that are records; the rest are running totals */
const STAT_RULES = {
	bestCombo: highest,
	blitzBest: highest,
	blitzMostSolved: highest,
	fastest: lowest
};

/**
 * Applies a rule to every key of a record, in the other copy's key order.
 * @template {Record<string, any>} T
 * @param {T} base
 * @param {T} mine
 * @param {T} theirs
 * @param {(key: string) => Rule} rule
 * @returns {T}
 */
function each(base, mine, theirs, rule) {
	/** @type {Record<string, any>} */
	const out = {};
	for (const key of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
		const value = rule(key)(base[key], mine[key], theirs[key]);
		if (value !== undefined) out[key] = value;
	}
	return /** @type {T} */ (out);
}

/**
 * The profile another open copy saved (`theirs`) with this copy's unsaved changes (`mine`) put
 * back on top, where `base` is the save both started from. Totals such as coins take both
 * copies' changes, records keep the better value, each mode's saved game is the newer of the two,
 * and anything else changed here stays as it is here. With nothing changed here the result is
 * `theirs`, key for key, unless a saved game in it is older than the one here.
 * Changes are not matched up beyond that: a reward both copies earned, or coins both spent,
 * in the half second before either saved counts twice.
 * @param {Profile} base
 * @param {Profile} mine
 * @param {Profile} theirs
 * @returns {Profile}
 */
export function mergeProfiles(base, mine, theirs) {
	/** @type {<K extends keyof Profile>(key: K, rule: Rule) => Profile[K]} */
	const pick = (key, rule) => rule(base[key], mine[key], theirs[key]);
	return {
		coins: pick('coins', added),
		unlocked: pick('unlocked', highest),
		stars: each(base.stars, mine.stars, theirs.stars, () => highest),
		best: each(base.best, mine.best, theirs.best, () => lowest),
		score: Math.min(MAX_SCORE, pick('score', added)),
		hints: pick('hints', added),
		tubes: pick('tubes', added),
		owned: pick('owned', both),
		theme: pick('theme', kept),
		skin: pick('skin', kept),
		settings: each(base.settings, mine.settings, theirs.settings, () => kept),
		stats: each(base.stats, mine.stats, theirs.stats, (key) => STAT_RULES[key] ?? added),
		achievements: each(base.achievements, mine.achievements, theirs.achievements, () => kept),
		daily: {
			done: each(base.daily.done, mine.daily.done, theirs.daily.done, () => kept),
			streak: kept(base.daily.streak, mine.daily.streak, theirs.daily.streak),
			best: highest(base.daily.best, mine.daily.best, theirs.daily.best),
			last: kept(base.daily.last, mine.daily.last, theirs.daily.last)
		},
		gift: pick('gift', kept),
		tutorialDone: pick('tutorialDone', kept),
		saved: pick('saved', savedGame),
		savedDaily: pick('savedDaily', savedGame),
		savedZen: pick('savedZen', savedGame),
		// Never lowered, even by a copy running a version from before resets were counted.
		resets: Math.max(mine.resets, theirs.resets)
	};
}

/** @param {Profile} profile */
export const totalStars = (profile) => Object.values(profile.stars).reduce((sum, s) => sum + s, 0);

/**
 * Local calendar date as YYYY-MM-DD.
 * @param {Date} [date]
 */
export function dateKey(date = new Date()) {
	const y = date.getFullYear();
	const m = String(date.getMonth() + 1).padStart(2, '0');
	const d = String(date.getDate()).padStart(2, '0');
	return `${y}-${m}-${d}`;
}

/**
 * The calendar day `delta` days from `date`.
 * @param {string} date
 * @param {number} delta
 */
function shiftDay(date, delta) {
	const shifted = new Date(`${date}T12:00:00`);
	shifted.setDate(shifted.getDate() + delta);
	return dateKey(shifted);
}

/**
 * The calendar day after `date`.
 * @param {string} date
 */
export const dayAfter = (date) => shiftDay(date, 1);

/**
 * The calendar day before `date`.
 * @param {string} date
 */
export const dayBefore = (date) => shiftDay(date, -1);

/**
 * Whether `later` is the calendar day after `earlier`.
 * @param {string} earlier
 * @param {string} later
 */
export const isNextDay = (earlier, later) => dayAfter(earlier) === later;
