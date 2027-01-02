<script>
	import { onDestroy, untrack } from 'svelte';
	import { fade, fly, scale } from 'svelte/transition';
	import { backOut } from 'svelte/easing';
	import House from '@lucide/svelte/icons/house';
	import Undo2 from '@lucide/svelte/icons/undo-2';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import Lightbulb from '@lucide/svelte/icons/lightbulb';
	import Plus from '@lucide/svelte/icons/plus';
	import FastForward from '@lucide/svelte/icons/fast-forward';
	import Settings from '@lucide/svelte/icons/settings';
	import Timer from '@lucide/svelte/icons/timer';
	import Coin from './Coin.svelte';
	import Icon from './Icon.svelte';
	import { skinById } from '../game/cosmetics.js';
	import { clock } from '../game/format.js';
	import { nextLevel } from '../game/levels.js';
	import { canMove, MAX_ADDED_TUBES } from '../game/rules.js';
	import { starsFor } from '../game/scoring.js';
	import { breakThen } from '../ads.js';
	import { DROP_GAP, completeGap, silenceForAd, sound } from '../fx/audio.js';
	import { clearParticles } from '../fx/particles.js';
	import { buzz, pulses } from '../fx/haptics.js';
	import { go, nav } from '../state/nav.svelte.js';
	import { profile, refresh } from '../state/profile.svelte.js';
	import { notify } from '../state/toasts.svelte.js';
	import { search } from '../puzzles.js';
	import {
		addTube,
		cancelHint,
		checkDeadEnd,
		findFinish,
		finish,
		game,
		hasYielded,
		HINT_PRICE,
		next,
		replay,
		requestHint,
		save,
		session,
		subtitle,
		tick,
		title,
		TUBE_PRICE
	} from '../state/session.svelte.js';
	import Board from './Board.svelte';
	import CoinChip from './CoinChip.svelte';
	import { askToReplace, askToReplay } from './open-level.js';
	import Results from './Results.svelte';

	/** @type {{ reduced: boolean }} */
	let { reduced } = $props();

	onDestroy(() => {
		cancelHint();
		// Confetti in flight goes with the puzzle, so none falls over the next screen or its ad. A
		// board reloading in place keeps it: Blitz drops in the next one while the last win's falls.
		clearParticles();
	});

	const skin = $derived(skinById(profile.skin));
	const liveStars = $derived(starsFor(game.moves, game.par));
	const blitz = $derived(session.mode === 'blitz');
	let showResult = $state(false);

	$effect(() => {
		if (!session.result) {
			showResult = false;
			return;
		}
		const timer = setTimeout(
			() => (showResult = true),
			// Long enough after the last tap that the ad never appears under a finger.
			1300
		);
		return () => clearTimeout(timer);
	});

	$effect(() =>
		game.on((e) => {
			if (e.type === 'select') {
				const tube = game.tubes[e.tube];
				sound.pick(tube[tube.length - 1].color);
				buzz(8);
			} else if (e.type === 'deselect') sound.tap();
			else if (e.type === 'invalid') {
				sound.invalid();
				buzz([15, 40, 15]);
			} else if (e.type === 'move') {
				// A ball sounds its color's note, but the auto-finish climbs the scale move by move,
				// starting again from the tonic after two octaves.
				const step = finishing ? run % 15 : e.balls[0].color;
				if (finishing) run += e.balls.length;
				e.balls.forEach((_, i) => setTimeout(() => sound.drop(step, i), reduced ? 0 : 230));
				buzz(pulses(e.balls.length, 10, DROP_GAP), reduced ? 0 : 230);
				save();
				checkDeadEnd();
				if (!finishing) findFinish().then((moves) => moves && playFinish(moves));
			} else if (e.type === 'complete') {
				setTimeout(() => sound.complete(e.combo), reduced ? 0 : 330);
				// One pulse per note of the completion's run, stronger in a combo.
				buzz(pulses(4, e.combo > 1 ? 22 : 14, completeGap(e.combo)), reduced ? 0 : 330);
				profile.stats.tubesCompleted++;
			} else if (e.type === 'reveal') sound.reveal();
			else if (e.type === 'win') {
				setTimeout(() => sound.win(), reduced ? 0 : 420);
				buzz([30, 60, 30, 60, 90]);
				finish(e.version);
				if (session.result?.mode === 'level' && session.level === 1) profile.tutorialDone = true;
			} else if (e.type === 'undo') {
				sound.undo();
				profile.stats.undos++;
				save();
			} else if (e.type === 'restart') {
				cancelHint();
				sound.whoosh();
				save();
			} else if (e.type === 'addTube') sound.buy();
		})
	);

	$effect(() => {
		if (nav.dialog || session.loading || game.won || session.result || !game.start.length) return;
		let last = document.visibilityState === 'visible' ? performance.now() : null;
		const update = () => {
			if (last === null) return;
			const seconds = Math.floor((performance.now() - last) / 1000);
			if (seconds <= 0) return;
			last += seconds * 1000;
			tick(seconds);
			if (blitz && session.blitz.left <= 10 && session.blitz.left > 0) sound.tick();
		};
		const visibility = () => {
			update();
			last = document.visibilityState === 'visible' ? performance.now() : null;
		};
		const timer = setInterval(update, 1000);
		// Flush before the app's lifecycle listeners persist the profile.
		document.addEventListener('visibilitychange', visibility, { capture: true });
		window.addEventListener('pagehide', update, { capture: true });
		return () => {
			update();
			clearInterval(timer);
			document.removeEventListener('visibilitychange', visibility, { capture: true });
			window.removeEventListener('pagehide', update, { capture: true });
		};
	});

	// First-time coaching on level 1: point at the next tube to tap.
	const coaching = $derived(
		session.mode === 'level' && session.level === 1 && !profile.tutorialDone
	);
	/** @type {[number, number] | null} */
	let coachMove = $state(null);
	$effect(() => {
		if (!coaching || session.loading || game.won) {
			coachMove = null;
			return;
		}
		const version = game.version;
		search(game.colorTubes, game.capacity, { weight: 1, maxNodes: 5000 }).then((r) => {
			if (version === game.version) coachMove = r.moves?.[0] ?? null;
		});
	});
	const pointer = $derived(
		coachMove ? (game.selected === coachMove[0] ? coachMove[1] : coachMove[0]) : -1
	);

	// A short card announcing a level's twist as the board drops in.
	/** @typedef {{ icon: import('./icons.js').IconName, title: string, text: string }} IntroCard */
	/** @type {IntroCard | null} */
	let intro = $state(null);
	$effect(() => {
		if (session.loading || !game.start.length) return;
		const card = untrack(
			/** @returns {IntroCard | null} */ () => {
				if (game.moves > 0) return null;
				if (session.mode === 'daily')
					return {
						icon: 'calendar-days',
						title: 'Daily Challenge',
						text: 'The same puzzle for everyone today'
					};
				if (session.boss)
					return { icon: 'crown', title: 'Boss level', text: 'A big board for double points' };
				if (session.mystery)
					return {
						icon: 'eye',
						title: 'Mystery',
						text: 'Balls stay hidden until you uncover them'
					};
				if (game.capacity === 5 && session.mode === 'level')
					return { icon: 'ruler', title: 'Tall tubes', text: 'Five balls to a tube' };
				return null;
			}
		);
		intro = card;
		if (!card) return;
		const timer = setTimeout(() => (intro = null), 1900);
		return () => clearTimeout(timer);
	});

	async function hint() {
		/** @type {Awaited<ReturnType<typeof requestHint>> | undefined} */
		let outcome;
		try {
			outcome = await requestHint();
		} catch {
			return;
		}
		if (outcome === 'ok') sound.hint();
		else if (outcome === 'empty')
			notify({
				icon: 'coins',
				title: 'Not enough coins',
				body: `A hint costs ${HINT_PRICE} coins`
			});
		else if (outcome === 'deadEnd')
			notify({ icon: 'brick-wall', title: 'Dead end', body: 'Undo a few moves to find a way out' });
		else if (outcome === 'unknown')
			notify({ icon: 'brain', title: 'Too tangled to tell', body: 'Try a few more moves first' });
	}

	function tube() {
		const outcome = addTube();
		if (outcome === 'empty')
			notify({
				icon: 'coins',
				title: 'Not enough coins',
				body: `An extra tube costs ${TUBE_PRICE} coins`
			});
		else if (outcome === 'max')
			notify({
				icon: 'test-tube',
				title: 'That’s plenty',
				body: `Up to ${MAX_ADDED_TUBES} extra tubes per puzzle`
			});
	}

	function undo() {
		if (session.loading) return;
		if (!game.undo()) sound.invalid();
	}

	// Auto-finish: once only matching moves remain, the board plays itself out.
	let finishing = $state(false);
	// Scale steps the auto-finish has climbed.
	let run = 0;
	/** @type {ReturnType<typeof setTimeout> | undefined} */
	let finishTimer;
	// The search can answer after the player has left the puzzle.
	let left = false;
	$effect(() => () => {
		left = true;
		clearTimeout(finishTimer);
	});

	/** @param {[number, number][]} moves single-ball moves that win from here */
	function playFinish(moves) {
		if (left || hasYielded() || session.loading || session.result || finishing || game.won) return;
		const board = game.start;
		finishing = true;
		run = 0;
		game.selected = -1;
		const step = () => {
			// Another copy's save may be in storage before its event arrives.
			refresh();
			if (
				left ||
				hasYielded() ||
				session.loading ||
				session.result ||
				board !== game.start ||
				!moves.length ||
				!canMove(game.colorTubes, ...moves[0], game.capacity)
			) {
				finishing = false;
				return;
			}
			game.move(...moves[0]);
			// With move stacks on, one move can carry several of the solver's single-ball moves.
			moves = moves.slice(game.history[game.history.length - 1].count);
			if (game.won) finishing = false;
			else finishTimer = setTimeout(step, reduced ? 120 : 380);
		};
		finishTimer = setTimeout(step, reduced ? 300 : 700);
	}

	// Another open copy can have played on in a level while the results were up here.
	const nextAsksFirst = () => session.mode === 'level' && askToReplace(nextLevel(session.level));
	const replayAsksFirst = () => session.mode === 'level' && askToReplay(session.level);

	/** @param {KeyboardEvent} e */
	function onKey(e) {
		if (
			nav.dialog ||
			session.loading ||
			session.result ||
			game.won ||
			finishing ||
			e.metaKey ||
			e.altKey
		)
			return;
		const key = e.key.toLowerCase();
		if (e.ctrlKey && key !== 'z') return;
		if (/^[0-9]$/.test(key)) {
			const i = (Number(key) + 9) % 10;
			if (i < game.tubes.length) game.tap(i);
		} else if (['z', 'u', 'backspace'].includes(key)) undo();
		else if (key === 'r') game.restart();
		else if (key === 'h' && !blitz) hint();
		else if (key === 'escape' && game.selected >= 0) game.tap(game.selected);
		else return;
		e.preventDefault();
	}
</script>

<svelte:window onkeydown={onKey} />

<section
	class="play"
	class:away={showResult}
	class:boss={session.boss}
	data-state={session.loading ? 'loading' : game.won ? 'won' : 'playing'}
>
	<header class="hud">
		<button class="icon-button" aria-label="Home" onclick={() => go('home')}
			><House size={22} /></button
		>
		<div class="title">
			<h1>{title()}</h1>
			<div class="tags">
				{#if subtitle()}<span>{subtitle()}</span>{/if}
				{#if session.boss}<span class="tag boss-tag"><Icon name="crown" size={12} /> Boss</span
					>{/if}
				{#if session.mystery}<span class="tag"><Icon name="eye" size={12} /> Mystery</span>{/if}
				{#if game.capacity === 5}<span class="tag"><Icon name="ruler" size={12} /> Tall</span>{/if}
			</div>
		</div>
		<CoinChip />
	</header>

	{#if blitz}
		<div class="stats pane slant edge blitz-stats">
			<div class="blitz-clock" class:hurry={session.blitz.left <= 10}>
				<Timer size={24} />
				{clock(session.blitz.left)}
			</div>
			<div><small>Solved</small><strong>{session.blitz.solved}</strong></div>
			<div><small>Score</small><strong>{session.blitz.score.toLocaleString()}</strong></div>
		</div>
	{:else}
		<div class="stats pane slant edge">
			<div><small>Moves</small><strong>{game.moves}</strong></div>
			<div class="meter" title="Par {game.par}" aria-label="{liveStars} stars at this pace">
				{#each [1, 2, 3] as n (n)}
					<span class="star" class:lit={liveStars >= n}>★</span>
				{/each}
				<small>Par {game.par}</small>
			</div>
			<div><small>Time</small><strong>{clock(game.seconds)}</strong></div>
		</div>
	{/if}

	<div class="board-wrap">
		{#if session.loading}
			<div class="loading" transition:fade={{ duration: 150 }}>
				<div class="spinner"></div>
				<p>Mixing balls…</p>
			</div>
		{:else}
			<Board
				{game}
				{skin}
				symbols={profile.settings.symbols}
				targets={profile.settings.targets && !finishing}
				{reduced}
				{pointer}
				onTap={(i) => !session.loading && !session.result && !finishing && game.tap(i)}
			/>
		{/if}
		{#if coaching && !session.loading && !game.won}
			<p class="coach" in:fly={{ y: 20, duration: 300 }}>
				{game.selected < 0
					? 'Tap a tube to pick up its top ball'
					: 'Now drop it on the same color, or into an empty tube'}
			</p>
		{/if}
		{#if intro}
			<div
				class="intro"
				class:boss-intro={session.boss}
				in:scale={{ start: 0.6, duration: 450, easing: backOut }}
				out:fade={{ duration: 300 }}
			>
				<span class="intro-icon"><Icon name={intro.icon} size={40} /></span>
				<b>{intro.title}</b>
				<small>{intro.text}</small>
			</div>
		{/if}
		{#if blitz && session.blitz.lastGain && game.won}
			<div class="gain" in:fly={{ y: 30, duration: 400, easing: backOut }}>
				+{session.blitz.lastGain.toLocaleString()}
			</div>
		{/if}
	</div>

	{#if finishing}
		<div class="finishing" role="status" transition:fly={{ y: 40, duration: 300, easing: backOut }}>
			<FastForward size={20} /><strong>Only moves left</strong>
		</div>
	{:else if (game.deadEnd || game.stuck) && !game.won && !session.loading}
		<div class="stuck" role="alert" transition:fly={{ y: 40, duration: 300, easing: backOut }}>
			<strong>{game.stuck ? 'No moves left!' : 'Dead end ahead'}</strong>
			<span
				>{game.stuck
					? 'Undo, restart, or add a tube.'
					: 'This position can’t be solved. Try undoing.'}</span
			>
		</div>
	{/if}

	<nav class="toolbar pane slant edge">
		<button
			class="tool lit"
			aria-label="Undo"
			onclick={undo}
			disabled={session.loading ||
				!!session.result ||
				!game.history.length ||
				game.won ||
				finishing}
		>
			<span class="bubble"><Undo2 size={22} /></span><span>Undo</span>
		</button>
		<button
			class="tool lit"
			aria-label="Restart"
			onclick={() => game.restart()}
			disabled={session.loading ||
				!!session.result ||
				!game.history.length ||
				game.won ||
				finishing}
		>
			<span class="bubble"><RotateCcw size={22} /></span><span>Restart</span>
		</button>
		{#if !blitz}
			<button
				class="tool lit"
				onclick={hint}
				disabled={session.loading || session.hintBusy || game.won || finishing}
				aria-label={profile.hints > 0
					? `Hint, ${profile.hints} left`
					: `Hint for ${HINT_PRICE} coins`}
			>
				<span class="bubble"><Lightbulb size={22} /></span><span>Hint</span>
				<b class="badge" class:price={profile.hints <= 0}
					>{#if profile.hints > 0}{profile.hints}{:else}<Coin size={11} />{HINT_PRICE}{/if}</b
				>
			</button>
			<button
				class="tool"
				onclick={tube}
				disabled={session.loading || game.won || finishing || game.tubesAdded >= MAX_ADDED_TUBES}
				aria-label={profile.tubes > 0
					? `Add tube, ${profile.tubes} left`
					: `Add tube for ${TUBE_PRICE} coins`}
			>
				<span class="bubble"><Plus size={22} /></span><span>Tube</span>
				<b class="badge" class:price={profile.tubes <= 0}
					>{#if profile.tubes > 0}{profile.tubes}{:else}<Coin size={11} />{TUBE_PRICE}{/if}</b
				>
			</button>
		{/if}
		<button class="tool" aria-label="Settings" onclick={() => (nav.dialog = 'settings')}>
			<span class="bubble"><Settings size={22} /></span><span>Settings</span>
		</button>
	</nav>
</section>

{#if showResult && session.result}
	<Results
		result={session.result}
		onnext={(breakNext, stillDue) => {
			sound.tap();
			if (nextAsksFirst()) return;
			if (!breakNext) return next();
			const { result } = session;
			breakThen({
				// The phone's back button works under an ad, so the player may have left.
				here: () => session.result === result && nav.screen === 'play',
				allowed: stillDue,
				pause: () => {
					silenceForAd(true);
					// So no key press reaches the button under the ad.
					/** @type {HTMLElement | null} */ (document.activeElement)?.blur();
				},
				resume: () => silenceForAd(false),
				go: () => nextAsksFirst() || next()
			});
		}}
		onreplay={() => {
			sound.tap();
			if (!replayAsksFirst()) replay();
		}}
		onhome={() => go(session.mode === 'level' ? 'levels' : 'home')}
	/>
{/if}

<style>
	.play {
		position: relative;
		z-index: 1;
		display: grid;
		grid-template-rows: auto auto 1fr auto;
		height: 100%;
		max-width: 1100px;
		margin: 0 auto;
		padding: calc(8px + env(safe-area-inset-top)) 12px calc(8px + env(safe-area-inset-bottom));
	}
	/* The results screen takes its place; the board stays mounted. */
	.play.away {
		display: none;
	}
	/* Behind these panes there is only the theme's smooth gradient and a few drifting particles, so
	   their backdrop blur barely shows: the insides look the same without it in every theme. Drawing
	   it is a large share of the first frame after Play on a phone, so it is left out here. */
	.hud > :global(.icon-button)::before,
	.hud :global(.coins)::before,
	.toolbar::before {
		-webkit-backdrop-filter: none;
		backdrop-filter: none;
	}
	/* On a short screen the stats sit over the title (below), where the blur keeps them readable. */
	@media (height > 520px) {
		.stats::before {
			-webkit-backdrop-filter: none;
			backdrop-filter: none;
		}
	}
	.hud {
		display: grid;
		grid-template-columns: auto 1fr auto;
		align-items: center;
		gap: 8px;
	}
	.title {
		text-align: center;
		min-width: 0;
	}
	h1 {
		margin: 0;
		font-family: var(--display);
		font-size: clamp(22px, 6vw, 30px);
		font-weight: 900;
		line-height: 1.05;
	}
	.tags {
		display: flex;
		justify-content: center;
		flex-wrap: wrap;
		gap: 6px;
		font-size: 12px;
		color: var(--muted);
	}
	.tag {
		display: inline-flex;
		align-items: center;
		gap: 3px;
		padding: 0 8px;
		border-radius: 999px;
		background: var(--surface-strong);
		color: var(--text);
	}
	.boss-tag {
		background: linear-gradient(90deg, #ffcf3f, #ff8a1f);
		color: #3a1d00;
		font-weight: 700;
	}
	.stats {
		display: grid;
		grid-template-columns: 1fr auto 1fr;
		align-items: center;
		gap: 8px;
		margin: 8px auto 0;
		padding: 8px 16px;
		width: min(420px, 100%);
	}
	.stats:not(.blitz-stats) > .meter {
		border-inline: 1px solid var(--edge);
		padding-inline: 14px;
	}
	.stats > div {
		display: grid;
		text-align: center;
	}
	.stats small {
		color: var(--accent);
		font-family: var(--display);
		font-size: 13px;
		font-weight: 800;
		text-transform: uppercase;
		letter-spacing: 0.04em;
	}
	.stats strong {
		font-family: var(--display);
		font-size: 26px;
		font-weight: 800;
		line-height: 1.1;
		font-variant-numeric: tabular-nums;
	}
	.meter small {
		color: var(--text);
	}
	.meter {
		display: flex !important;
		align-items: center;
		gap: 2px;
		flex-wrap: wrap;
		justify-content: center;
		width: 124px;
	}
	.meter small {
		width: 100%;
		font-weight: 700;
	}
	.star {
		font-size: 22px;
		color: var(--surface-strong);
		transition:
			color 0.3s,
			transform 0.3s;
	}
	.star.lit {
		color: #ffcf3f;
		background: linear-gradient(180deg, #ffe680, #ffc21a 70%, #f5a300);
		background-clip: text;
		-webkit-background-clip: text;
		-webkit-text-fill-color: transparent;
		filter: drop-shadow(0 0 6px rgb(255 207 63 / 0.55));
	}
	.blitz-clock {
		display: flex;
		align-items: center;
		gap: 6px;
		font-size: 26px;
		font-weight: 700;
		font-family: var(--display);
	}
	.blitz-clock.hurry {
		color: #ff4d5e;
		animation: pulse 0.5s ease-in-out infinite alternate;
	}
	/* A pinch or a double tap on the board never zooms the page; around the board it can. One
	   finger still drags a zoomed-in page. */
	.board-wrap {
		position: relative;
		min-height: 0;
		margin: 4px 0;
		touch-action: pan-x pan-y;
	}
	/* Safari on iPhone and iPad zooms on a double tap unless the value is manipulation, so quick
	   taps on the tubes keep that value there, and a pinch on the board still zooms. */
	@supports (-webkit-touch-callout: none) {
		.board-wrap {
			touch-action: manipulation;
		}
	}
	.loading {
		position: absolute;
		inset: 0;
		display: grid;
		place-content: center;
		justify-items: center;
		gap: 12px;
		color: var(--muted);
	}
	.spinner {
		width: 44px;
		height: 44px;
		border-radius: 50%;
		border: 5px solid var(--surface-strong);
		border-top-color: var(--accent);
		animation: spin 0.8s linear infinite;
	}
	.coach {
		position: absolute;
		left: 50%;
		bottom: 8px;
		transform: translateX(-50%);
		margin: 0;
		width: max-content;
		max-width: calc(100% - 16px);
		padding: 8px 16px;
		border-radius: 18px;
		background: var(--panel);
		border: 1px solid var(--surface-strong);
		text-align: center;
		font-weight: 600;
		box-shadow: 0 8px 20px rgb(0 0 0 / 0.25);
	}
	.intro {
		position: absolute;
		left: 50%;
		top: 40%;
		translate: -50% -50%;
		display: grid;
		justify-items: center;
		gap: 2px;
		padding: 16px 28px;
		border-radius: 24px;
		background: var(--panel);
		border: 1px solid var(--surface-strong);
		box-shadow: 0 20px 50px rgb(0 0 0 / 0.4);
		pointer-events: none;
		z-index: 4;
		text-align: center;
	}
	.intro-icon {
		color: var(--accent);
	}
	.boss-intro .intro-icon {
		color: #ffcf3f;
	}
	.intro b {
		font-family: var(--display);
		font-size: 26px;
	}
	.intro small {
		color: var(--muted);
	}
	.boss-intro {
		border-color: #ffcf3f;
		box-shadow:
			0 0 40px rgb(255 207 63 / 0.35),
			0 20px 50px rgb(0 0 0 / 0.4);
	}
	.gain {
		position: absolute;
		left: 50%;
		top: 30%;
		transform: translateX(-50%);
		font-family: var(--display);
		font-size: 44px;
		font-weight: 700;
		color: var(--accent);
		text-shadow: 0 4px 20px rgb(0 0 0 / 0.4);
		pointer-events: none;
	}
	.stuck,
	.finishing {
		position: absolute;
		left: 50%;
		bottom: calc(86px + env(safe-area-inset-bottom));
		transform: translateX(-50%);
		display: grid;
		text-align: center;
		gap: 2px;
		padding: 10px 18px;
		border-radius: 18px;
		background: linear-gradient(135deg, #ff5f6d, #c2366b);
		color: #fff;
		box-shadow: 0 10px 30px rgb(194 54 107 / 0.45);
		width: max-content;
		max-width: calc(100% - 24px);
		z-index: 5;
		/* A message only: taps go through to the tubes under it. */
		pointer-events: none;
	}
	.finishing {
		display: flex;
		align-items: center;
		gap: 8px;
		background: linear-gradient(
			135deg,
			var(--accent-2),
			color-mix(in oklab, var(--accent-2), #000 25%)
		);
		box-shadow: 0 10px 30px color-mix(in srgb, var(--accent-2), transparent 55%);
	}
	/* One slanted glass bar, split by hairlines, like the links on the home screen. */
	.toolbar {
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: 1fr;
		justify-self: center;
		width: min(420px, calc(100% - 12px));
		padding: 2px 8px;
	}
	.tool + .tool {
		border-left: 1px solid var(--edge);
	}
	.tool {
		position: relative;
		display: grid;
		justify-items: center;
		gap: 0;
		min-width: 0;
		padding: 4px 2px 6px;
		background: none;
		border: 0;
		color: var(--text);
		font-size: 13px;
		font-weight: 700;
	}
	.bubble {
		width: 36px;
		height: 34px;
	}
	.tool:not(:disabled):hover .bubble {
		color: var(--accent);
	}
	.tool:disabled {
		opacity: 0.4;
	}
	.badge {
		position: absolute;
		top: 0;
		right: calc(50% - 28px);
		min-width: 20px;
		padding: 1px 6px;
		border-radius: 999px;
		background: var(--accent);
		box-shadow: 0 2px 6px rgb(0 0 0 / 0.3);
		color: var(--on-accent);
		font-family: var(--display);
		font-size: 12px;
		font-weight: 800;
		display: inline-flex;
		align-items: center;
		gap: 2px;
	}
	.badge.price {
		background: var(--accent-2);
		color: #fff;
	}
	@media (max-height: 520px) {
		.play {
			grid-template-columns: 1fr auto;
			grid-template-rows: auto 1fr;
			column-gap: 12px;
		}
		.hud {
			grid-row: 1;
			grid-column: 1 / -1;
		}
		.title {
			text-align: left;
		}
		.tags {
			justify-content: flex-start;
		}
		.stats {
			grid-row: 1;
			grid-column: 1 / -1;
			justify-self: center;
			margin: 0;
			width: auto;
			padding: 2px 14px;
			gap: 14px;
			z-index: 1;
		}
		.stats strong {
			font-size: 16px;
		}
		.board-wrap {
			grid-row: 2;
			grid-column: 1;
		}
		.toolbar {
			grid-row: 2;
			grid-column: 2;
			--skew: 0deg;
			grid-auto-flow: row;
			align-self: center;
			width: auto;
			padding: 6px 2px;
		}
		.tool + .tool {
			border-left: 0;
			border-top: 1px solid var(--edge);
		}
		.tool {
			min-width: 0;
			padding: 2px;
		}
		.bubble {
			width: 44px;
			height: 44px;
		}
		.tool span:not(.bubble) {
			display: none;
		}
	}
	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}
	@keyframes pulse {
		to {
			transform: scale(1.08);
		}
	}
</style>
