// One puzzle in play: the board, move history, and the events effects react to.
import {
	canMove,
	dealCovers,
	isSolved,
	isTubeComplete,
	shiftBalls,
	topRun,
	usefulMoves
} from '../game/rules.js';
import { resumeBoard } from '../game/snapshot.js';

/** @typedef {import('../game/snapshot.js').Ball} Ball */
/** @typedef {import('../game/snapshot.js').HistoryEntry} HistoryEntry */

/**
 * @typedef {{ type: 'select', tube: number }
 *   | { type: 'deselect', tube: number }
 *   | { type: 'invalid', tube: number }
 *   | { type: 'only', from: number, to: number }
 *   | { type: 'move', from: number, to: number, balls: Ball[] }
 *   | { type: 'reveal', tube: number }
 *   | { type: 'complete', tube: number, color: number, combo: number }
 *   | { type: 'win', version: number }
 *   | { type: 'undo', from: number, to: number }
 *   | { type: 'restart' }
 *   | { type: 'addTube' }} GameEvent
 */

/**
 * @typedef {object} Snapshot
 * @property {Ball[][]} start
 * @property {Ball[][]} tubes
 * @property {HistoryEntry[]} history
 * @property {number} capacity
 * @property {number} par
 * @property {number} moves
 * @property {number} seconds
 * @property {number} undos
 * @property {number} hintsUsed
 * @property {number} tubesAdded
 * @property {number} bestCombo
 * @property {string} [attempt] see Game.attempt; left out for a board as dealt
 * @property {number} [combo]
 * @property {number | null} [lastComplete]
 */

/** Two tube completions this many moves apart or closer build a combo. */
const COMBO_WINDOW = 4;

/** @param {Ball[]} tube */
const colorsOf = (tube) => tube.map((b) => b.color);

export class Game {
	/** @type {Ball[][]} */
	tubes = $state.raw([]);
	/** @type {HistoryEntry[]} */
	history = $state.raw([]);
	capacity = $state(4);
	par = $state(0);
	selected = $state(-1);
	moves = $state(0);
	seconds = $state(0);
	combo = $state(0);
	bestCombo = $state(0);
	undos = $state(0);
	hintsUsed = $state(0);
	tubesAdded = $state(0);
	won = $state(false);
	/** @type {{ from: number, to: number } | null} */
	hint = $state.raw(null);
	deadEnd = $state(false);
	/** Bumped on every position change so stale async results can be ignored. */
	version = $state(0);
	/**
	 * Names this play of the board from a restart or replay on, so another open copy's save of
	 * the same board from before it is not taken for this one played on. A board just dealt has
	 * none, since copies that deal the same puzzle deal the same board.
	 * @type {string | null}
	 */
	attempt = null;

	colorTubes = $derived(this.tubes.map(colorsOf));
	/**
	 * The board as the player sees it: each hidden ball counts as a color of its
	 * own, so nothing the player does or is told depends on what is still hidden.
	 */
	knownTubes = $derived(
		this.tubes.map((tube) => tube.map((b) => (b.hidden ? -1 - b.id : b.color)))
	);
	stuck = $derived(
		!this.won && this.tubes.length > 0 && usefulMoves(this.knownTubes, this.capacity).length === 0
	);
	hasHidden = $derived(this.tubes.some((tube) => tube.some((b) => b.hidden)));
	/** Tubes the held ball may drop into. */
	destinations = $derived(
		this.selected < 0
			? []
			: this.tubes.flatMap((_, i) =>
					canMove(this.colorTubes, this.selected, i, this.capacity) ? [i] : []
				)
	);

	/** @type {Ball[][]} */
	start = $state.raw([]);
	lastComplete = -Infinity;
	/** @type {Set<(event: GameEvent) => void>} */
	// eslint-disable-next-line svelte/prefer-svelte-reactivity -- subscribers, not UI state
	listeners = new Set();

	/**
	 * @param {() => { stacks: boolean, autoMove: boolean }} settings whether whole
	 *   same-color runs move at once, and whether a ball with one place to go drops there
	 */
	constructor(settings) {
		this.settings = settings;
	}

	/** @param {(event: GameEvent) => void} listener */
	on(listener) {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	/** @param {GameEvent} event */
	emit(event) {
		for (const listener of this.listeners) listener(event);
	}

	/**
	 * @param {number[][]} tubes
	 * @param {number} capacity
	 * @param {number} par
	 * @param {boolean} mystery hide every ball below the top
	 */
	load(tubes, capacity, par, mystery) {
		let id = 0;
		this.start = dealCovers(
			tubes.map((tube) => tube.map((color) => ({ id: id++, color }))),
			mystery
		);
		this.capacity = capacity;
		this.par = par;
		this.seconds = 0;
		this.undos = 0;
		this.hintsUsed = 0;
		this.tubesAdded = 0;
		this.bestCombo = 0;
		this.attempt = null;
		this.reset();
	}

	reset() {
		this.tubes = [...this.start, ...Array.from({ length: this.tubesAdded }, () => [])];
		this.history = [];
		this.selected = -1;
		this.moves = 0;
		this.combo = 0;
		this.won = false;
		this.hint = null;
		this.deadEnd = false;
		this.lastComplete = -Infinity;
		this.version++;
	}

	restart() {
		if (!this.history.length) return;
		this.reset();
		this.newAttempt();
		this.emit({ type: 'restart' });
	}

	/** Starts a new play of the board, as a restart or replay does. */
	newAttempt() {
		this.attempt = Array.from(crypto.getRandomValues(new Uint32Array(2)), (n) =>
			n.toString(36)
		).join('');
	}

	/** @param {number} i */
	isComplete(i) {
		return isTubeComplete(this.colorTubes[i], this.capacity);
	}

	/** How many balls lift from tube `i` when it is selected. */
	liftCount(/** @type {number} */ i) {
		return this.settings().stacks ? topRun(this.knownTubes[i]) : 1;
	}

	/** @param {number} i */
	canPick(i) {
		return this.tubes[i].length > 0 && !this.isComplete(i);
	}

	/**
	 * Tapping a tube picks up its top ball, drops a held ball into it, or
	 * switches to it when the drop is not allowed.
	 * @param {number} i
	 */
	tap(i) {
		if (this.won || !this.tubes[i]) return;
		const held = this.selected;
		if (held === -1) {
			if (this.canPick(i)) {
				this.selected = i;
				this.emit({ type: 'select', tube: i });
				this.dropIfOnlyMove(i);
			} else this.emit({ type: 'invalid', tube: i });
			return;
		}
		if (held === i) {
			this.selected = -1;
			this.emit({ type: 'deselect', tube: i });
			return;
		}
		if (canMove(this.colorTubes, held, i, this.capacity)) {
			this.move(held, i);
			return;
		}
		this.emit({ type: 'invalid', tube: i });
		this.selected = -1;
		this.emit({ type: 'deselect', tube: held });
		if (this.canPick(i)) {
			this.selected = i;
			this.emit({ type: 'select', tube: i });
			this.dropIfOnlyMove(i);
		}
	}

	/**
	 * With the setting on, a ball with exactly one useful place to go drops there
	 * by itself.
	 * @param {number} from
	 */
	dropIfOnlyMove(from) {
		if (!this.settings().autoMove) return;
		const moves = usefulMoves(this.knownTubes, this.capacity).filter(([f]) => f === from);
		if (moves.length !== 1) return;
		const [, to] = moves[0];
		this.emit({ type: 'only', from, to });
		this.move(from, to);
	}

	/**
	 * @param {number} from
	 * @param {number} to
	 */
	move(from, to) {
		const count = Math.min(this.liftCount(from), this.capacity - this.tubes[to].length);
		const { tubes, balls, revealed, sealed } = shiftBalls(
			this.tubes,
			from,
			to,
			count,
			this.capacity
		);
		this.tubes = tubes;
		this.history = [...this.history, { from, to, count }];
		this.moves += count;
		this.selected = -1;
		this.hint = null;
		this.deadEnd = false;
		this.version++;

		const completed = this.isComplete(to);
		if (completed) {
			this.combo = this.moves - this.lastComplete <= COMBO_WINDOW + count ? this.combo + 1 : 1;
			this.lastComplete = this.moves;
			this.bestCombo = Math.max(this.bestCombo, this.combo);
		}
		const won = isSolved(this.colorTubes, this.capacity);
		if (won) this.won = true;

		this.emit({ type: 'move', from, to, balls });
		if (revealed) this.emit({ type: 'reveal', tube: from });
		if (sealed) this.emit({ type: 'reveal', tube: to });
		if (completed) {
			this.emit({ type: 'complete', tube: to, color: balls[0].color, combo: this.combo });
		}
		if (won) {
			this.emit({ type: 'win', version: this.version });
		}
	}

	undo() {
		const last = this.history[this.history.length - 1];
		if (!last || this.won) return false;
		const { from, to, count } = last;
		const tubes = [...this.tubes];
		const balls = tubes[to].slice(tubes[to].length - count);
		tubes[to] = tubes[to].slice(0, tubes[to].length - count);
		tubes[from] = [...tubes[from], ...balls];
		this.tubes = tubes;
		this.history = this.history.slice(0, -1);
		this.moves -= count;
		this.undos++;
		this.selected = -1;
		this.hint = null;
		this.deadEnd = false;
		this.combo = 0;
		this.lastComplete = -Infinity;
		this.version++;
		this.emit({ type: 'undo', from, to });
		return true;
	}

	addTube() {
		this.tubes = [...this.tubes, []];
		this.tubesAdded++;
		this.selected = -1;
		this.hint = null;
		this.deadEnd = false;
		this.version++;
		this.emit({ type: 'addTube' });
	}

	/** @returns {Snapshot} */
	snapshot() {
		return {
			start: this.start,
			tubes: this.tubes,
			history: this.history,
			capacity: this.capacity,
			par: this.par,
			moves: this.moves,
			seconds: this.seconds,
			undos: this.undos,
			hintsUsed: this.hintsUsed,
			tubesAdded: this.tubesAdded,
			bestCombo: this.bestCombo,
			combo: this.combo,
			lastComplete: Number.isFinite(this.lastComplete) ? this.lastComplete : null,
			...(this.attempt && { attempt: this.attempt })
		};
	}

	/**
	 * Loads a saved game unless it fails its checks or is already won, which leaves the board as
	 * it was.
	 * @param {any} s a saved snapshot, checked before use
	 * @param {import('../game/generator.js').PuzzleSpec} spec the puzzle it is for
	 */
	restore(s, spec) {
		const board = resumeBoard(s, spec);
		if (!board || isSolved(board.tubes.map(colorsOf), s.capacity)) return false;
		this.start = board.start;
		this.capacity = s.capacity;
		this.par = s.par;
		this.tubesAdded = s.tubesAdded;
		this.reset();
		this.tubes = board.tubes;
		this.history = s.history;
		this.moves = s.moves;
		this.seconds = s.seconds;
		this.undos = s.undos;
		this.hintsUsed = s.hintsUsed;
		this.bestCombo = s.bestCombo;
		// Older saves omit active-combo state; keep valid active streaks and fall back otherwise.
		const completedTubes = board.tubes.filter((t) =>
			isTubeComplete(
				t.map((b) => b.color),
				s.capacity
			)
		).length;
		const hasActiveCombo =
			Number.isInteger(s.combo) &&
			s.combo > 0 &&
			s.combo <= s.bestCombo &&
			s.combo <= completedTubes &&
			Number.isInteger(s.lastComplete) &&
			s.lastComplete > 0 &&
			s.lastComplete <= s.moves;
		this.combo = hasActiveCombo ? s.combo : 0;
		this.lastComplete = hasActiveCombo ? s.lastComplete : -Infinity;
		this.attempt = typeof s.attempt === 'string' ? s.attempt : null;
		return true;
	}
}
