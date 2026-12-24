import { sound } from '../fx/audio.js';
import { go, nav } from '../state/nav.svelte.js';
import { refresh } from '../state/profile.svelte.js';
import { levelReplacedBy, startLevel } from '../state/session.svelte.js';

/**
 * Opens a level the player picked, asking first when that would cost them another one they have
 * started.
 * @param {number} level
 */
export function openLevel(level) {
	sound.tap();
	refresh();
	if (levelReplacedBy(level)) {
		nav.picked = level;
		nav.dialog = 'replace';
		return;
	}
	startLevel(level);
	go('play');
}
