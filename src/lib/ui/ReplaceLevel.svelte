<script>
	import { sound } from '../fx/audio.js';
	import { go, nav } from '../state/nav.svelte.js';
	import { refresh } from '../state/profile.svelte.js';
	import { levelReplacedBy, replay, startLevel, unfinishedLevel } from '../state/session.svelte.js';
	import Modal from './Modal.svelte';

	const picked = nav.picked;
	const replaying = nav.dialog === 'replay';
	const unfinished = $derived(replaying ? unfinishedLevel() : levelReplacedBy(picked));
	const same = $derived(unfinished === picked);

	// Another open copy can finish the level meanwhile, which leaves nothing to ask.
	$effect(() => {
		if (!unfinished) nav.dialog = '';
	});

	/**
	 * @param {number} level
	 * @param {boolean} [again] whether to replay the puzzle just finished
	 */
	function play(level, again) {
		sound.tap();
		const asked = unfinished;
		refresh();
		// Another copy went on with a different level: the player has not been asked about that one.
		if (unfinished !== asked) return;
		if (again) replay();
		else startLevel(level);
		go('play');
	}
</script>

<Modal title="Level {unfinished} isn’t finished" onclose={() => (nav.dialog = '')}>
	<p>
		Starting {#if same}over{:else}Level {picked}{/if} clears your progress in Level {unfinished}.
	</p>
	<!-- New buttons for each level asked about, so a press begun on one question can't answer the next. -->
	{#key unfinished}
		<div class="choices">
			<button class="primary" onclick={() => play(unfinished)}>Continue Level {unfinished}</button>
			<button class="secondary" onclick={() => play(picked, replaying)}
				>{#if same}Start over{:else}Start Level {picked}{/if}</button
			>
		</div>
	{/key}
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
