import { sound } from '../fx/audio.js';
import { go, nav } from '../state/nav.svelte.js';
import { refresh } from '../state/profile.svelte.js';
import { levelReplacedBy, startLevel } from '../state/session.svelte.js';

/**
 * Asks before starting a level that would replace another one the player has started, and says
 * whether it asked. From the results it asks over the level map, so the question covers no ad.
 * @param {number} level
 */
export function askToReplace(level) {
	refresh();
	if (!levelReplacedBy(level)) return false;
	if (nav.screen === 'play') go('levels');
	nav.picked = level;
	nav.dialog = 'replace';
	return true;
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
