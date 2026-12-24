// The player's saved progress, kept in local storage.
import { newlyEarned } from '../game/achievements.js';
import {
	dateKey,
	defaultProfile,
	mergeProfiles,
	onlyClockRan,
	revisionOf,
	sanitizeProfile,
	SAVE_SLOTS,
	slotOf,
	sortSaves,
	STORAGE_KEY,
	withKnownSaves
} from '../game/profile.js';
import { notify } from './toasts.svelte.js';

/** @typedef {import('../game/profile.js').SaveSlot} SaveSlot */

/**
 * The save this copy last read from or wrote to storage.
 * @type {string | null}
 */
let stored = null;
/**
 * That save as a profile, with the saved games an older version dropped from it still in place.
 * What the profile holds beyond it is this copy's unsaved changes.
 */
let base = defaultProfile();
/**
 * Set when another open copy reset progress. This copy then saves nothing more and reloads to
 * start from the reset profile, as the copy that reset did, so a board or a result it still
 * shows cannot bring progress back.
 */
let retired = false;
/**
 * Called when another open copy's saved game replaces this copy's, told which slot it is in and
 * whether it is the same game with only its clock run on.
 * @type {(slot: SaveSlot, clockOnly: boolean) => void}
 */
let onSavedGame = () => {};

/** @param {string | null} text */
function parse(text) {
	try {
		return sortSaves(sanitizeProfile(text ? JSON.parse(text) : null));
	} catch {
		return null;
	}
}

function load() {
	/** @type {string | null} */
	let raw = null;
	try {
		raw = stored = localStorage.getItem(STORAGE_KEY);
	} catch {
		/* Storage is blocked: play continues without saving. */
	}
	const loaded = parse(raw);
	if (loaded) return (base = loaded);
	// Keep an unreadable save so it can be recovered by hand, then start fresh.
	try {
		if (raw) localStorage.setItem(`${STORAGE_KEY}.unreadable`, raw);
	} catch {
		/* Storage is blocked or full: play continues without saving. */
	}
	return defaultProfile();
}

export const profile = $state(load());

/** The highest revision of a saved game this copy has read or written, by slot. */
const revisions = {
	saved: revisionOf(profile.saved),
	savedDaily: revisionOf(profile.savedDaily),
	savedZen: revisionOf(profile.savedZen)
};

/**
 * Puts a game in its mode's slot, or for a finished one only its mode and attempt, as the slot's
 * newest revision.
 * A revision is the time of the change, so of two copies' saves the one played last wins, and it
 * is always above every revision this copy has seen, even after the device's clock is set back.
 * @param {{ mode: string, attempt?: string, [key: string]: unknown }} saved `attempt` names this play of the
 *   puzzle, from the deal to the win
 * @param {number} [changed] when the player changed the game; 0 for a board just dealt, which
 *   replaces what this copy has seen but not moves another copy made meanwhile
 */
export function saveGame(saved, changed = Date.now()) {
	const slot = slotOf(saved.mode);
	revisions[slot] = Math.max(revisions[slot] + 1, changed);
	profile[slot] = { ...saved, revision: revisions[slot] };
}

/**
 * Takes in what another open copy of the game saved since this one last read storage, saved game
 * included, and puts this copy's unsaved changes back on top, so the next write builds on both.
 * Storage is read directly because its events can arrive late or after this copy next saves; an
 * event only says when to look.
 * @param {(saved: any) => boolean} [wanted] which saved game the player is opening, if any. An
 *   unfinished game of another puzzle that this copy has not stored yet is about to be replaced,
 *   so it does not count against a wanted one in storage.
 */
function sync(wanted) {
	const current = localStorage.getItem(STORAGE_KEY);
	// Nothing there (removed, or emptied by something else): the next save puts this copy's back.
	if (!current || current === stored) return;
	const read = parse(current);
	// An unreadable save from the other copy: keep this one's.
	if (!read) return;
	if (read.resets > profile.resets) {
		retired = true;
		location.reload();
		return;
	}
	// A copy running a version with one saved game for every mode drops the slots it does not know.
	const theirs = current.includes('"savedDaily":') ? read : withKnownSaves(base, read);
	const held = $state.snapshot(profile);
	/** @type {import('../game/profile.js').Profile} */
	const mine = { ...held };
	for (const slot of SAVE_SLOTS) {
		const game = /** @type {any} */ (held[slot]);
		if (wanted && theirs[slot] && wanted(theirs[slot]) && game?.game && !wanted(game))
			mine[slot] = base[slot];
	}
	const merged = mergeProfiles(base, mine, theirs);
	Object.assign(profile, merged);
	stored = current;
	base = theirs;
	for (const slot of SAVE_SLOTS) {
		revisions[slot] = Math.max(revisions[slot], revisionOf(theirs[slot]));
		if (JSON.stringify(merged[slot]) !== JSON.stringify(held[slot]))
			onSavedGame(slot, onlyClockRan(merged[slot], held[slot]));
	}
}

/**
 * Sets what to do when another open copy's saved game replaces this copy's.
 * @param {(slot: SaveSlot, clockOnly: boolean) => void} listener told the save's slot, and
 *   whether only the game's clock changed
 */
export function whenSavedGameReplaced(listener) {
	onSavedGame = listener;
}

/**
 * Takes in what other open copies saved, as when this copy comes back into view.
 * @param {(saved: any) => boolean} [wanted] which saved game the player is opening, if any
 */
export function refresh(wanted) {
	if (retired) return;
	try {
		sync(wanted);
	} catch {
		/* Storage is blocked: this copy keeps what it has. */
	}
}

/** Stores the profile unless storage already holds it. */
function write() {
	const json = JSON.stringify(profile);
	if (json === stored) return;
	localStorage.setItem(STORAGE_KEY, json);
	stored = json;
	base = $state.snapshot(profile);
}

/**
 * Saves the profile on top of what any other open copy saved; the game keeps working when
 * storage is full or blocked. An unchanged profile is not written, which keeps a copy left open
 * in another tab from writing when it is hidden or closed.
 */
export function persist() {
	if (retired) return;
	try {
		sync();
		if (!retired) write();
	} catch {
		/* Progress lasts until the page closes. */
	}
}

window.addEventListener('storage', (event) => {
	if (event.key === STORAGE_KEY) refresh();
});

/** @param {number} amount */
export function earn(amount) {
	profile.coins += amount;
	profile.stats.coinsEarned += amount;
}

/** @param {number} amount */
export function spend(amount) {
	if (profile.coins < amount) return false;
	profile.coins -= amount;
	return true;
}

/**
 * Awards any achievements the profile now meets and returns them. Each one is announced
 * unless `quiet`, for a screen that shows them itself.
 */
export function checkAchievements(quiet = false) {
	/** @type {ReturnType<typeof newlyEarned>} */
	const all = [];
	// Rewards can unlock further achievements (coins earned), so repeat until settled.
	for (let earned = newlyEarned(profile); earned.length; earned = newlyEarned(profile)) {
		for (const a of earned) {
			profile.achievements[a.id] = dateKey();
			earn(a.reward);
			all.push(a);
			if (!quiet)
				notify({ icon: a.icon, title: a.title, body: `Achievement unlocked · +${a.reward} coins` });
		}
	}
	return all;
}

/** Starts over. The count of resets goes up, which is how other open copies know to start over too. */
export function resetProfile() {
	let resets = profile.resets;
	try {
		// Another copy may have reset since this one last looked.
		resets = Math.max(resets, parse(localStorage.getItem(STORAGE_KEY))?.resets ?? 0);
	} catch {
		/* Storage is blocked: no other copy can save either. */
	}
	Object.assign(profile, defaultProfile(), { resets: resets + 1 });
	try {
		write();
	} catch {
		/* The reset lasts until the page closes. */
	}
}
