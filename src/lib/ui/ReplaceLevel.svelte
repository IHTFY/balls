<script>
	import { sound } from '../fx/audio.js';
	import { go, nav } from '../state/nav.svelte.js';
	import { levelReplacedBy, startLevel } from '../state/session.svelte.js';
	import Modal from './Modal.svelte';

	const picked = nav.picked;
	const unfinished = levelReplacedBy(picked);

	/** @param {number} level */
	function play(level) {
		sound.tap();
		startLevel(level);
		go('play');
	}
</script>

<Modal title="Level {unfinished} isn’t finished" onclose={() => (nav.dialog = '')}>
	<p>Starting Level {picked} clears your moves in Level {unfinished}.</p>
	<div class="choices">
		<button class="primary" onclick={() => play(unfinished)}>Continue Level {unfinished}</button>
		<button class="secondary" onclick={() => play(picked)}>Start Level {picked}</button>
	</div>
</Modal>

<style>
	p {
		margin: 0 0 16px;
		color: var(--muted);
	}
	.choices {
		display: grid;
		gap: 10px;
	}
</style>
