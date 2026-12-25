// Sounds and music are recordings of sampled instruments, rendered by scripts/sounds.
// The effects share one sprite file; sfx-sprite.json says where each one starts.
import SPRITE from './sfx-sprite.json' with { type: 'json' };
import { KEYS, ballNote, color, completeNote } from './pitch.js';

/** Each file in Ogg Opus, with AAC for browsers that can't decode Opus. */
const FILES = {
	sfx: {
		ogg: new URL('../../assets/audio/sfx.ogg', import.meta.url).href,
		m4a: new URL('../../assets/audio/sfx.m4a', import.meta.url).href
	},
	menu: {
		ogg: new URL('../../assets/audio/music-menu.ogg', import.meta.url).href,
		m4a: new URL('../../assets/audio/music-menu.m4a', import.meta.url).href
	},
	play: {
		ogg: new URL('../../assets/audio/music-play.ogg', import.meta.url).href,
		m4a: new URL('../../assets/audio/music-play.m4a', import.meta.url).href
	},
	blitz: {
		ogg: new URL('../../assets/audio/music-blitz.ogg', import.meta.url).href,
		m4a: new URL('../../assets/audio/music-blitz.m4a', import.meta.url).href
	}
};
/** @typedef {keyof typeof FILES} AudioFile */
/** @typedef {'menu' | 'play' | 'blitz'} Scene */

const SFX_GAIN = 0.9;
// The loops are mastered to -20 LUFS; this keeps them well under the effects.
const MUSIC_GAIN = 0.4;
const FADE_OUT = 1.2;
const FADE_IN = 0.8;
// Each loop is exactly 32 bars (at 100, 90, and 128 BPM), its tails already mixed into
// its start. Looping at the bar line keeps any padding a decoder adds out of the seam.
const LOOP_SECONDS = {
	menu: (32 * 4 * 60) / 100,
	play: (32 * 4 * 60) / 90,
	blitz: (32 * 4 * 60) / 128
};
// Hurrying plays the loop a semitone higher, and so 6% faster.
const HURRY_RATE = 2 ** (1 / 12);

/** @type {AudioContext | null} */
let ctx = null;
/** @type {GainNode} */
let sfxBus;
/** @type {GainNode} */
let musicBus;
let sfxOn = true;
let musicOn = false;
let appHidden = false;
// A full-screen ad covers the game.
let adShowing = false;
/** @type {Scene} */
let scene = 'menu';
let hurry = false;

/** @type {Map<AudioFile, Promise<AudioBuffer | null>>} */
const buffers = new Map();
/** @type {AudioBuffer | null} */
let sfxBuffer = null;

function audio() {
	if (!ctx) {
		ctx = new AudioContext();
		// A safety net for many sounds at once; single sounds peak below its threshold.
		const limiter = ctx.createDynamicsCompressor();
		limiter.threshold.value = -3;
		limiter.knee.value = 0;
		limiter.ratio.value = 20;
		limiter.attack.value = 0.003;
		limiter.release.value = 0.1;
		limiter.connect(ctx.destination);
		sfxBus = ctx.createGain();
		sfxBus.gain.value = SFX_GAIN;
		sfxBus.connect(limiter);
		musicBus = ctx.createGain();
		musicBus.gain.value = MUSIC_GAIN;
		musicBus.connect(limiter);
	}
	// Resuming fails until the first user gesture; the next sound tries again. A
	// download finishing while the app is hidden or under an ad mustn't wake it.
	if (ctx.state === 'suspended' && !appHidden && !adShowing) ctx.resume().catch(() => {});
	return ctx;
}

/**
 * Downloads and decodes a file once. Some browsers claim Opus support and then
 * fail to decode it, so a failure falls back to AAC. Resolves null offline.
 * @param {AudioFile} name
 */
function load(name) {
	let pending = buffers.get(name);
	if (!pending) {
		const c = audio();
		/** @type {('ogg' | 'm4a')[]} */
		const formats = new Audio().canPlayType('audio/ogg; codecs="opus"') ? ['ogg', 'm4a'] : ['m4a'];
		pending = (async () => {
			for (const format of formats) {
				try {
					const response = await fetch(FILES[name][format]);
					if (!response.ok) continue;
					return await c.decodeAudioData(await response.arrayBuffer());
				} catch {
					// Try the next format; with none left the sound stays silent.
				}
			}
			if (buffers.get(name) === pending) buffers.delete(name);
			return null;
		})();
		buffers.set(name, pending);
	}
	return pending;
}

/**
 * Plays one effect from the sprite.
 * @param {keyof typeof SPRITE} name
 * @param {number} [at] seconds from now
 * @param {number} [cents] how far to raise it; it also plays that much faster
 */
function play(name, at = 0, cents = 0) {
	// Under an ad, a sound would wait and play when the ad closes.
	if (!sfxOn || adShowing) return;
	const c = audio();
	if (!sfxBuffer) {
		// The first sounds after unlocking may beat the download; they are skipped.
		void load('sfx').then((b) => (sfxBuffer = b));
		return;
	}
	const [start, length] = SPRITE[name];
	const source = c.createBufferSource();
	source.buffer = sfxBuffer;
	source.detune.value = cents;
	source.connect(sfxBus);
	source.start(c.currentTime + at, start, length);
}

/** Seconds between the balls of a stack move, and between a completion's notes. */
export const DROP_GAP = 0.06;
const COMPLETE_GAP = 0.07;

/** The key of the music playing, raised a semitone while it hurries. */
function key() {
	const { tonic, cents } = KEYS[scene];
	return { tonic, cents: cents + (hurry ? 100 : 0) };
}

/**
 * A pick or drop on a step of the music's scale, counted from its tonic.
 * @param {'pick' | 'drop'} kind
 * @param {number} step
 * @param {number} [at]
 */
function ball(kind, step, at = 0) {
	const k = key();
	const { name, cents } = ballNote(kind, k.tonic + step);
	play(/** @type {keyof typeof SPRITE} */ (name), at, cents + k.cents);
}

/** @param {number} combo */
function completion(combo) {
	const k = key();
	const note = completeNote(combo, k.tonic);
	return { ...note, cents: note.cents + k.cents };
}

/**
 * Seconds between a completion's notes as it plays: shifting it also changes its speed.
 * @param {number} combo
 */
export const completeGap = (combo) => COMPLETE_GAP / 2 ** (completion(combo).cents / 1200);

export const sound = {
	/** Each color has its own step of the scale. */
	pick: (/** @type {number} */ c) => ball('pick', color(c)),
	/** The ball at index in a move; the first lands on step, each after it a step higher. */
	drop: (/** @type {number} */ step, /** @type {number} */ index) =>
		ball('drop', step + index, index * DROP_GAP),
	invalid: () => play('invalid'),
	/** An arpeggio a scale step higher for each completion of a combo, with a chime in one. */
	complete: (/** @type {number} */ combo) => {
		const { name, chime, cents } = completion(combo);
		play(/** @type {keyof typeof SPRITE} */ (name), 0, cents);
		if (combo > 1) play(/** @type {keyof typeof SPRITE} */ (chime), 0.3, cents);
	},
	win: () => play('win'),
	/** Plays for star number 1, 2, or 3. */
	star: (/** @type {number} */ n) =>
		play(/** @type {keyof typeof SPRITE} */ (`star${Math.min(Math.max(n, 1), 3)}`)),
	coin: () => play('coin'),
	tap: () => play('tap'),
	undo: () => play('undo'),
	hint: () => play('hint'),
	reveal: () => play('reveal'),
	buy: () => play('buy'),
	tick: () => play('tick'),
	whoosh: () => play('whoosh')
};

/** @param {boolean} on */
export function setSound(on) {
	sfxOn = on;
}

/** Wakes the audio context; browsers only allow this after a user gesture. */
export function unlockAudio() {
	if (!sfxOn && !musicOn) return;
	audio();
	if (sfxOn && !sfxBuffer) void load('sfx').then((b) => (sfxBuffer = b));
}

/** @type {{ scene: Scene, source: AudioBufferSourceNode, gain: GainNode } | null} */
let current = null;
/** Cleanup callbacks for music sources currently fading out. @type {Set<(stop?: boolean) => void>} */
const fading = new Set();
/** Bumped on every change, so a slow download can't start an outdated loop. */
let generation = 0;

/** @param {Scene | null} [keep] */
function evictMusic(keep = null) {
	for (const key of buffers.keys()) {
		if (key !== 'sfx' && key !== keep) buffers.delete(key);
	}
}

function stopCurrent() {
	if (!current || !ctx) return;
	const { scene: oldScene, source, gain } = current;
	current = null;
	buffers.delete(oldScene);
	let cleaned = false;
	/** @param {boolean} [stop] */
	const release = (stop = false) => {
		if (cleaned) return;
		cleaned = true;
		fading.delete(release);
		source.onended = null;
		if (stop) {
			try {
				source.stop();
			} catch {
				// The source may already have ended before silencing ran.
			}
		}
		source.disconnect();
		gain.disconnect();
		source.buffer = null;
	};
	if (ctx.state !== 'running') {
		release(true);
		return;
	}
	fading.add(release);
	source.onended = () => release();
	gain.gain.setTargetAtTime(0, ctx.currentTime, FADE_OUT / 4);
	source.stop(ctx.currentTime + FADE_OUT);
}

async function startScene() {
	const want = ++generation;
	const target = scene;
	if (current?.scene === target) return;
	const pending = load(target);
	const buffer = await pending;
	if (want !== generation || !musicOn || !buffer || current?.scene === target) {
		if (buffers.get(target) === pending && (!musicOn || scene !== target)) buffers.delete(target);
		return;
	}
	const c = audio();
	stopCurrent();
	const source = c.createBufferSource();
	source.buffer = buffer;
	source.loop = true;
	source.loopEnd = LOOP_SECONDS[target];
	source.playbackRate.value = hurry ? HURRY_RATE : 1;
	const gain = c.createGain();
	gain.gain.setValueAtTime(0, c.currentTime);
	gain.gain.linearRampToValueAtTime(1, c.currentTime + FADE_IN);
	source.connect(gain).connect(musicBus);
	source.start();
	current = { scene: target, source, gain };
	evictMusic(target);
}

/** @param {boolean} on */
export function setMusic(on) {
	musicOn = on;
	if (on) void startScene();
	else {
		generation++;
		stopCurrent();
		evictMusic();
	}
}

/**
 * Picks the loop for what's on screen: a bouncy one for the menus, a calmer
 * one while playing, and a driving one for Blitz. Switching crossfades.
 * @param {Scene} next
 */
export function setMusicScene(next) {
	scene = next;
	if (musicOn) void startScene();
}

/**
 * Speeds the music up a semitone while time runs out, and back down after.
 * @param {boolean} on
 */
export function setMusicHurry(on) {
	if (on === hurry) return;
	hurry = on;
	if (current && ctx)
		current.source.playbackRate.setTargetAtTime(on ? HURRY_RATE : 1, ctx.currentTime, 0.15);
}

/** Silences everything while the app is hidden. */
export function suspendAudio(/** @type {boolean} */ hidden) {
	appHidden = hidden;
	applySilence();
}

/** Silences everything under a full-screen ad, even when the player leaves the app and returns. */
export function silenceForAd(/** @type {boolean} */ showing) {
	adShowing = showing;
	applySilence();
}

function applySilence() {
	if (!ctx) return;
	// A failed suspend or resume leaves audio as it was, which is harmless.
	if (appHidden || adShowing) {
		for (const release of [...fading]) release(true);
		ctx.suspend().catch(() => {});
	} else if (sfxOn || musicOn) ctx.resume().catch(() => {});
}
