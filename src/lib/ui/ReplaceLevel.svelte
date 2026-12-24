<script>
	import { sound } from '../fx/audio.js';
	import { go, nav } from '../state/nav.svelte.js';
	import { refresh } from '../state/profile.svelte.js';
	import { levelReplacedBy, startLevel } from '../state/session.svelte.js';
	import Modal from './Modal.svelte';

	const picked = nav.picked;
	const unfinished = $derived(levelReplacedBy(picked));

	// Another open copy can finish the level meanwhile, which leaves nothing to ask.
	$effect(() => {
		if (!unfinished) nav.dialog = '';
	});

	/** @param {number} level */
	function play(level) {
		sound.tap();
		const asked = unfinished;
		refresh();
		// Another copy went on with a different level: the player has not been asked about that one.
		if (unfinished !== asked) return;
		startLevel(level);
		go('play');
	}
</script>

<Modal title="Level {unfinished} isn’t finished" onclose={() => (nav.dialog = '')}>
	<p>Starting Level {picked} clears your progress in Level {unfinished}.</p>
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
