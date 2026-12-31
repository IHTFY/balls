import assert from 'node:assert/strict';
import { test } from 'node:test';

let fresh = 0;

const flush = () => new Promise((resolve) => setTimeout(resolve));

/**
 * Extracts the logical audio asset name from a resolved file URL.
 * @param {string} url
 */
function assetName(url) {
	if (url.includes('sfx.')) return 'sfx';
	if (url.includes('music-menu.')) return 'menu';
	if (url.includes('music-play.')) return 'play';
	if (url.includes('music-blitz.')) return 'blitz';
	return url;
}

/**
 * @typedef {{
 *   buffer: { name: string } | null,
 *   loop: boolean,
 *   loopEnd: number,
 *   playbackRate: { value: number, targets: [number, number, number][], setTargetAtTime: (value: number, at: number, tc: number) => void },
 *   detune: { value: number },
 *   onended: (() => void) | null,
 *   started: boolean,
 *   stopCalls: (number | undefined)[],
 *   disconnected: boolean,
 *   gain: FakeGain | null
 * }} FakeSource
 * @typedef {{
 *   gain: { value: number, setValueAtTime: () => void, linearRampToValueAtTime: () => void, setTargetAtTime: () => void },
 *   disconnected: boolean
 * }} FakeGain
 */

/**
 * Asserts that a source has let go of its buffer and left the audio graph.
 * @param {FakeSource} source
 */
function assertReleased(source) {
	assert.equal(source.disconnected, true);
	assert.equal(source.gain?.disconnected, true);
	assert.equal(source.buffer, null);
}

/** The name of the audio a source is playing. */
const playing = (/** @type {FakeSource} */ source) => source.buffer?.name;

/**
 * Installs a controllable Web Audio + fetch environment and loads a fresh audio module.
 * @param {import('node:test').TestContext} t
 * @param {{ initialState?: AudioContextState, deferred?: Map<string, PromiseWithResolvers<void>> }} [options]
 */
async function setupAudio(t, options = {}) {
	const prevAudio = globalThis.Audio;
	const prevAudioContext = globalThis.AudioContext;
	const prevFetch = globalThis.fetch;

	/** @type {string[]} */
	const fetched = [];
	/** @type {FakeSource[]} */
	const sources = [];
	/** @type {FakeGain[]} */
	const gains = [];
	let suspendCalls = 0;
	let resumeCalls = 0;

	/** @type {{ state: AudioContextState, currentTime: number }} */
	const ctxState = {
		state: options.initialState ?? 'running',
		currentTime: 10
	};

	class FakeAudio {
		canPlayType() {
			return 'probably';
		}
	}

	class FakeAudioContext {
		get state() {
			return ctxState.state;
		}
		get currentTime() {
			return ctxState.currentTime;
		}
		destination = {};
		createDynamicsCompressor() {
			return {
				threshold: { value: 0 },
				knee: { value: 0 },
				ratio: { value: 0 },
				attack: { value: 0 },
				release: { value: 0 },
				connect: (/** @type {unknown} */ node) => node
			};
		}
		createGain() {
			/** @type {FakeGain & { connect: (node: unknown) => unknown, disconnect: () => void }} */
			const node = {
				gain: {
					value: 1,
					setValueAtTime: () => {},
					linearRampToValueAtTime: () => {},
					setTargetAtTime: () => {}
				},
				disconnected: false,
				connect: (/** @type {unknown} */ next) => next,
				disconnect() {
					node.disconnected = true;
				}
			};
			gains.push(node);
			return node;
		}
		createBufferSource() {
			/** @type {FakeSource & { connect: (node: FakeGain) => FakeGain, disconnect: () => void, start: () => void, stop: (when?: number) => void }} */
			const node = {
				buffer: null,
				loop: false,
				loopEnd: 0,
				playbackRate: {
					value: 1,
					targets: [],
					/** @param {number} value @param {number} at @param {number} tc */
					setTargetAtTime(value, at, tc) {
						node.playbackRate.targets.push([value, at, tc]);
					}
				},
				detune: { value: 0 },
				onended: null,
				started: false,
				stopCalls: [],
				disconnected: false,
				gain: null,
				connect(next) {
					node.gain = next;
					return next;
				},
				disconnect() {
					node.disconnected = true;
				},
				start() {
					node.started = true;
				},
				stop(when) {
					node.stopCalls.push(when);
				}
			};
			sources.push(node);
			return node;
		}
		/** @param {ArrayBuffer} data */
		decodeAudioData(data) {
			const name = new TextDecoder().decode(data);
			return Promise.resolve({ name });
		}
		suspend() {
			suspendCalls++;
			ctxState.state = 'suspended';
			return Promise.resolve();
		}
		resume() {
			resumeCalls++;
			ctxState.state = 'running';
			return Promise.resolve();
		}
	}

	/** @param {string | URL | Request} input */
	const fakeFetch = async (input) => {
		const url = input instanceof Request ? input.url : String(input);
		const name = assetName(url);
		fetched.push(name);
		const gate = options.deferred?.get(name);
		if (gate) {
			options.deferred?.delete(name);
			await gate.promise;
		}
		const bytes = new TextEncoder().encode(name);
		return {
			ok: true,
			arrayBuffer: () =>
				Promise.resolve(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength))
		};
	};

	Object.assign(globalThis, {
		Audio: FakeAudio,
		AudioContext: FakeAudioContext,
		fetch: fakeFetch
	});
	t.after(() => {
		Object.assign(globalThis, {
			Audio: prevAudio,
			AudioContext: prevAudioContext,
			fetch: prevFetch
		});
	});

	/** @type {unknown} */
	const loaded = await import(`../src/lib/fx/audio.js?${String(fresh++)}`);
	const mod = /** @type {typeof import('../src/lib/fx/audio.js')} */ (loaded);
	return {
		mod,
		fetched,
		sources,
		gains,
		ctxState,
		counts: () => ({ suspendCalls, resumeCalls })
	};
}

test('switching scenes evicts previous music buffers, cleans up onended, and keeps sfx cached', async (t) => {
	const { mod, fetched, sources } = await setupAudio(t);

	mod.unlockAudio();
	await flush();
	assert.deepEqual(fetched, ['sfx']);

	mod.setMusicScene('menu');
	mod.setMusic(true);
	await flush();
	assert.deepEqual(fetched, ['sfx', 'menu']);
	const menuSource = sources[0];
	assert.equal(playing(menuSource), 'menu');
	assert.equal(menuSource.loop, true);
	assert.equal(menuSource.loopEnd, (32 * 4 * 60) / 100);

	// Re-selecting the active scene reuses the cached buffer without refetching.
	mod.setMusicScene('menu');
	await flush();
	assert.deepEqual(fetched, ['sfx', 'menu']);

	mod.setMusicScene('play');
	await flush();
	assert.deepEqual(fetched, ['sfx', 'menu', 'play']);
	const playSource = sources[1];
	assert.equal(playing(playSource), 'play');
	assert.equal(playSource.loopEnd, (32 * 4 * 60) / 90);
	assert.equal(menuSource.stopCalls.length, 1);
	assert.equal(typeof menuSource.onended, 'function');
	menuSource.onended?.();
	assertReleased(menuSource);
	assert.equal(menuSource.onended, null);

	mod.setMusicScene('blitz');
	await flush();
	assert.deepEqual(fetched, ['sfx', 'menu', 'play', 'blitz']);
	const blitzSource = sources[2];
	assert.equal(playing(blitzSource), 'blitz');
	assert.equal(blitzSource.loopEnd, (32 * 4 * 60) / 128);
	playSource.onended?.();
	assertReleased(playSource);

	// Switching back to menu fetches it again because it was evicted on transition.
	mod.setMusicScene('menu');
	await flush();
	assert.deepEqual(fetched, ['sfx', 'menu', 'play', 'blitz', 'menu']);

	// Sound effects remain cached across music transitions and never refetch.
	mod.sound.tap();
	assert.equal(playing(sources[sources.length - 1]), 'sfx');
	assert.equal(fetched.filter((name) => name === 'sfx').length, 1);
});

test('setMusic(false) evicts the active scene and releases immediately when suspended', async (t) => {
	const { mod, fetched, sources, ctxState } = await setupAudio(t, { initialState: 'suspended' });
	// Keep context suspended by marking the app hidden before starting music.
	mod.suspendAudio(true);
	mod.setMusicScene('menu');
	mod.setMusic(true);
	await flush();
	assert.equal(ctxState.state, 'suspended');
	assert.deepEqual(fetched, ['menu']);
	const menuSource = sources[0];
	assert.equal(playing(menuSource), 'menu');

	mod.setMusic(false);
	assert.equal(menuSource.stopCalls.length, 1);
	assertReleased(menuSource);
	assert.equal(menuSource.onended, null);

	// Turning music back on refetches because setMusic(false) evicted menu.
	mod.setMusic(true);
	await flush();
	assert.deepEqual(fetched, ['menu', 'menu']);
});

test('silencing for an ad or hiding flushes fading sources and preserves silence contracts', async (t) => {
	const { mod, sources, ctxState, counts } = await setupAudio(t);

	mod.setMusicScene('menu');
	mod.setMusic(true);
	await flush();
	const menuSource = sources[0];

	mod.setMusicScene('play');
	await flush();
	assert.equal(menuSource.disconnected, false);
	assert.equal(typeof menuSource.onended, 'function');

	mod.silenceForAd(true);
	assert.equal(ctxState.state, 'suspended');
	assert.equal(counts().suspendCalls, 1);
	assertReleased(menuSource);
	assert.equal(menuSource.onended, null);

	// Hiding while an ad is up keeps audio suspended even after the ad closes.
	mod.suspendAudio(true);
	mod.silenceForAd(false);
	assert.equal(ctxState.state, 'suspended');

	mod.suspendAudio(false);
	assert.equal(ctxState.state, 'running');
	assert.equal(counts().resumeCalls, 1);
});

test('switching scenes or disabling music mid-decode does not retain the cancelled buffer', async (t) => {
	/** @type {PromiseWithResolvers<void>} */
	const menuGate = Promise.withResolvers();
	/** @type {PromiseWithResolvers<void>} */
	const blitzGate = Promise.withResolvers();
	const { mod, fetched, sources } = await setupAudio(t, {
		deferred: new Map([
			['menu', menuGate],
			['blitz', blitzGate]
		])
	});

	mod.setMusicScene('menu');
	mod.setMusic(true);
	await flush();
	assert.deepEqual(fetched, ['menu']);

	// Switch to play before menu finishes decoding.
	mod.setMusicScene('play');
	await flush();
	assert.deepEqual(fetched, ['menu', 'play']);
	assert.equal(sources.length, 1);
	assert.equal(playing(sources[0]), 'play');

	// Resolve the superseded menu download; it must not start or stay cached.
	menuGate.resolve();
	await flush();
	assert.equal(sources.length, 1);

	mod.setMusicScene('menu');
	await flush();
	assert.deepEqual(fetched, ['menu', 'play', 'menu']);
	assert.equal(playing(sources[1]), 'menu');

	// Start blitz, then turn music off before blitz resolves.
	mod.setMusicScene('blitz');
	await flush();
	assert.deepEqual(fetched, ['menu', 'play', 'menu', 'blitz']);
	mod.setMusic(false);
	blitzGate.resolve();
	await flush();

	mod.setMusic(true);
	await flush();
	assert.deepEqual(fetched, ['menu', 'play', 'menu', 'blitz', 'blitz']);
});

test('setMusicHurry shifts playback rate on active and newly started scenes', async (t) => {
	const { mod, sources } = await setupAudio(t);
	const expectedRate = 2 ** (1 / 12);

	mod.setMusicScene('blitz');
	mod.setMusic(true);
	await flush();
	assert.equal(sources[0].playbackRate.value, 1);

	mod.setMusicHurry(true);
	assert.equal(sources[0].playbackRate.targets.length, 1);
	assert.equal(sources[0].playbackRate.targets[0][0], expectedRate);

	mod.setMusicScene('play');
	await flush();
	assert.equal(sources[1].playbackRate.value, expectedRate);
});
