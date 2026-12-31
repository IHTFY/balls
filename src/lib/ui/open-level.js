import { sound } from '../fx/audio.js';
import { go, nav } from '../state/nav.svelte.js';
import { refresh } from '../state/profile.svelte.js';
import { levelReplacedBy, startLevel, unfinishedLevel } from '../state/session.svelte.js';

/**
 * Asks before starting a level that would replace another one the player has started, and says
 * whether it asked. From the results it asks over the level map, so the question covers no ad.
 * @param {number} level
 */
export function askToReplace(level) {
	refresh();
	if (!levelReplacedBy(level)) return false;
	ask(level, 'replace');
	return true;
}

/**
 * Asks before replaying the level just finished when another open copy has a started game of any
 * level, this one included, and says whether it asked.
 * @param {number} level
 */
export function askToReplay(level) {
	refresh();
	if (!unfinishedLevel()) return false;
	ask(level, 'replay');
	return true;
}

/**
 * @param {number} level
 * @param {'replace' | 'replay'} dialog
 */
function ask(level, dialog) {
	if (nav.screen === 'play') go('levels');
	nav.picked = level;
	nav.dialog = dialog;
}

/**
 * Opens a level the player picked, asking first when that would cost them another one they have
 * started.
 * @param {number} level
 */
export function openLevel(level) {
	sound.tap();
	if (askToReplace(level)) return;
	startLevel(level);
	go('play');
}
