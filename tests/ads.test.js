import assert from 'node:assert/strict';
import { setMaxListeners } from 'node:events';
import { beforeEach, test } from 'node:test';

/** Script tags the module added, recorded instead of fetched. */
/** @type {(FakeNode & { src?: string })[]} */
let added;
/** @type {unknown[][]} */
let shown;
let online = true;
/** @type {Record<string, string>} */
let storage;
let cookie = '';
let cookieBlocked = false;
let storageBlocked = false;

let now = 0;

Object.defineProperty(globalThis, 'navigator', { get: () => ({ onLine: online }) });
Object.defineProperty(globalThis, 'performance', { configurable: true, value: { now: () => now } });
Object.defineProperty(globalThis, 'localStorage', {
	configurable: true,
	get: () => ({
		getItem: (/** @type {string} */ key) => {
			if (storageBlocked) throw new Error('SecurityError');
			return storage[key] ?? null;
		}
	})
});

/** A minimal page: the module only creates script tags and adds them to `head`. */
const body = new Set();
class FakeNode extends EventTarget {
	removed = false;
	get isConnected() {
		return body.has(this);
	}
	remove() {
		this.removed = true;
		body.delete(this);
	}
}
/** The window's events: the module waits for the player's first tap or key press. */
const events = new EventTarget();
// Each fresh copy of the module adds its own listeners.
setMaxListeners(Infinity, events);
const press = () => events.dispatchEvent(new Event('keydown'));
Object.assign(globalThis, {
	window: globalThis,
	addEventListener: events.addEventListener.bind(events),
	removeEventListener: events.removeEventListener.bind(events),
	document: {
		get cookie() {
			if (cookieBlocked) throw new Error('SecurityError');
			return cookie;
		},
		createElement: () => new FakeNode(),
		head: { appendChild: (/** @type {FakeNode} */ el) => added.push(el) }
	}
});

const tick = () => new Promise((resolve) => setTimeout(resolve));
let fresh = 0;
/** A new copy of the module, so each test starts with no loader. */
const loadAds = () =>
	/** @type {Promise<typeof import('../src/lib/ads.js')>} */ (
		import(`../src/lib/ads.js?${fresh++}`)
	);
/** An ad box attached to the page. */
const box = () => {
	const el = new FakeNode();
	body.add(el);
	return /** @type {HTMLElement} */ (/** @type {unknown} */ (el));
};

beforeEach(() => {
	added = [];
	body.clear();
	shown = [];
	online = true;
	storage = {};
	cookie = '';
	cookieBlocked = false;
	storageBlocked = false;
	now = 0;
	Object.assign(globalThis, {
		ihtfyAds: { show: (/** @type {unknown[]} */ ...args) => shown.push(args) }
	});
});

test('the loader is added once, then gets each box', async () => {
	const { showAd } = await loadAds();
	const a = box();
	showAd(a, 'a');
	showAd(a, 'b');
	assert.equal(added.length, 1);
	assert.equal(added[0].src, 'https://ihtfy.com/ads/v1.js');
	added[0].dispatchEvent(new Event('load'));
	await tick();
	assert.deepEqual(shown, [
		[a, 'a'],
		[a, 'b']
	]);
});

test('nothing loads offline', async () => {
	online = false;
	const { showAd } = await loadAds();
	showAd(box(), 'a');
	assert.equal(added.length, 0);
});

test('a failed load stays quiet, and the next game over tries again', async () => {
	const { showAd } = await loadAds();
	showAd(box(), 'a');
	added[0].dispatchEvent(new Event('error'));
	await tick();
	assert.equal(shown.length, 0);
	assert.equal(added[0].removed, true);
	showAd(box(), 'b');
	assert.equal(added.length, 2);
});

test('a box removed before the loader arrives gets no ad, so its replacement can', async () => {
	const { showAd } = await loadAds();
	const a = box();
	const b = box();
	showAd(a, 'same');
	a.remove();
	showAd(b, 'same');
	added[0].dispatchEvent(new Event('load'));
	await tick();
	assert.deepEqual(shown, [[b, 'same']]);
});

test('startup loads nothing for a visitor without an ad-free token', async () => {
	const { loadForBuyer } = await loadAds();
	loadForBuyer();
	assert.equal(added.length, 0);
});

test('a stored ad-free token loads the loader at startup, and a game over reuses it', async () => {
	storage['ihtfy-ad-free'] = 'x.y.z';
	const { loadForBuyer, showAd } = await loadAds();
	loadForBuyer();
	assert.equal(added.length, 1);
	assert.equal(added[0].src, 'https://ihtfy.com/ads/v1.js');
	const a = box();
	showAd(a, 'a');
	assert.equal(added.length, 1);
	added[0].dispatchEvent(new Event('load'));
	await tick();
	assert.deepEqual(shown, [[a, 'a']]);
});

test('an ad-free cookie alone loads the loader at startup', async () => {
	cookie = 'a=1; ihtfy-ad-free=x.y.z';
	const { loadForBuyer } = await loadAds();
	loadForBuyer();
	assert.equal(added.length, 1);
});

test('a frame that cannot read cookies still starts', async () => {
	cookieBlocked = true;
	const { loadForBuyer } = await loadAds();
	assert.doesNotThrow(() => loadForBuyer());
	assert.equal(added.length, 0);
});

test('with storage off, the cookie still loads the loader at startup', async () => {
	storageBlocked = true;
	cookie = 'ihtfy-ad-free=x.y.z';
	const { loadForBuyer } = await loadAds();
	assert.doesNotThrow(() => loadForBuyer());
	assert.equal(added.length, 1);
});

test('a failed startup load is tried again at the next game over', async () => {
	storage['ihtfy-ad-free'] = 'x.y.z';
	const { loadForBuyer, showAd } = await loadAds();
	loadForBuyer();
	added[0].dispatchEvent(new Event('error'));
	await tick();
	showAd(box(), 'a');
	assert.equal(added.length, 2);
});

test('with storage and cookies both unreadable, startup loads nothing and does not throw', async () => {
	storageBlocked = true;
	cookieBlocked = true;
	const { loadForBuyer } = await loadAds();
	assert.doesNotThrow(() => loadForBuyer());
	assert.equal(added.length, 0);
});

test('mayBeAdFree finds a token in storage or a cookie', async () => {
	const { mayBeAdFree } = await loadAds();
	assert.equal(mayBeAdFree(), false);
	storage['ihtfy-ad-free'] = 'x.y.z';
	assert.equal(mayBeAdFree(), true);
	storage = {};
	cookie = 'ihtfy-ad-free=x.y.z';
	assert.equal(mayBeAdFree(), true);
});

test('the ad beside the puzzle loads nothing before the first tap or key press', async () => {
	const { playAdKey, showPlayAd } = await loadAds();
	const a = box();
	const key = playAdKey();
	showPlayAd(a, key);
	await tick();
	assert.equal(added.length, 0);
	press();
	await tick();
	assert.equal(added.length, 1);
	added[0].dispatchEvent(new Event('load'));
	await tick();
	assert.deepEqual(shown, [[a, 'play/1']]);
});

test('a box beside the puzzle that left the page before the first tap gets no ad', async () => {
	const { playAdKey, showPlayAd } = await loadAds();
	const a = box();
	showPlayAd(a, playAdKey());
	a.remove();
	press();
	await tick();
	assert.equal(added.length, 0);
});

/** Lets the loader arrive and the box be handed to it. */
const placeAll = async () => {
	added.at(-1)?.dispatchEvent(new Event('load'));
	await tick();
};

test('a game started within a minute of the last ad keeps its key; a later one or a new size gets a new key', async () => {
	const { playAdKey, showPlayAd } = await loadAds();
	assert.equal(playAdKey(), 'play/1');
	press();
	now = 5_000;
	showPlayAd(box(), 'play/1');
	await tick();
	await placeAll();
	now = 64_999;
	assert.equal(playAdKey(), 'play/1');
	now = 65_000;
	assert.equal(playAdKey(), 'play/2');
	assert.equal(playAdKey(true), 'play/3');
});

test('the minute counts from the placement, so a slow loader does not use it up', async () => {
	const { playAdKey, showPlayAd } = await loadAds();
	press();
	const a = box();
	showPlayAd(a, playAdKey());
	await tick();
	// Requested at 0, but the loader takes 90 s to arrive: nothing is placed yet.
	now = 90_000;
	assert.equal(playAdKey(), 'play/2');
	await placeAll();
	assert.deepEqual(shown, [[a, 'play/1']]);
	// Placed at 90 s: a game started 30 s later keeps the ad, one at 150 s gets a new one.
	now = 120_000;
	assert.equal(playAdKey(), 'play/2');
	now = 150_000;
	assert.equal(playAdKey(), 'play/3');
});

test('a box that left the page before the loader arrived never starts the minute', async () => {
	const { playAdKey, showPlayAd } = await loadAds();
	press();
	const a = box();
	showPlayAd(a, playAdKey());
	await tick();
	a.remove();
	now = 1_000;
	await placeAll();
	assert.equal(shown.length, 0);
	now = 2_000;
	assert.equal(playAdKey(), 'play/2');
});

test('showing the same key again in a new box does not restart the minute', async () => {
	const { playAdKey, showPlayAd } = await loadAds();
	press();
	showPlayAd(box(), playAdKey());
	await tick();
	await placeAll();
	now = 30_000;
	showPlayAd(box(), playAdKey());
	await tick();
	now = 60_000;
	assert.equal(playAdKey(), 'play/2');
});

test('only the results screen and, after a game, the home screen get a box', async () => {
	const { adForScreen, RESULT_AD_SLOT } = await loadAds();
	const state = { buyer: false, played: true };
	assert.deepEqual(adForScreen('results', state), { slot: RESULT_AD_SLOT });
	assert.deepEqual(adForScreen('home', state), { slot: RESULT_AD_SLOT });
	assert.equal(adForScreen('home', { ...state, played: false }), null);
	for (const screen of [
		'play',
		'levels',
		'shop',
		'trophies',
		'stats',
		'settings',
		'howto',
		'zen',
		'gift'
	])
		assert.equal(adForScreen(screen, state), null, screen);
});

test('the results screen gets no box while the play ad sits beside the puzzle', async () => {
	const { adForScreen } = await loadAds();
	assert.equal(adForScreen('results', { buyer: false, played: true, beside: true }), null);
});

test('the play screen never gets a box, whatever else is true', async () => {
	const { adForScreen } = await loadAds();
	for (const buyer of [false, true])
		for (const played of [false, true])
			for (const covered of [false, true])
				assert.equal(adForScreen('play', { buyer, played, covered }), null);
});

test('a buyer never gets a box', async () => {
	const { adForScreen } = await loadAds();
	for (const screen of ['results', 'home', 'play', 'levels'])
		assert.equal(adForScreen(screen, { buyer: true, played: true }), null, screen);
});

test('the home screen gets no box while the gift button or a dialog covers it', async () => {
	const { adForScreen } = await loadAds();
	assert.equal(adForScreen('home', { buyer: false, played: true, covered: true }), null);
});

test('a screen ad takes the largest size that fits and none when nothing does', async () => {
	const { AD_ASIDE_EXTRA, fitAdSize } = await loadAds();
	assert.equal(fitAdSize(AD_ASIDE_EXTRA + 250), '300x250');
	assert.equal(fitAdSize(AD_ASIDE_EXTRA + 249), '320x100');
	assert.equal(fitAdSize(AD_ASIDE_EXTRA + 100), '320x100');
	assert.equal(fitAdSize(AD_ASIDE_EXTRA + 99), '320x50');
	assert.equal(fitAdSize(AD_ASIDE_EXTRA + 50), '320x50');
	assert.equal(fitAdSize(AD_ASIDE_EXTRA + 49), null);
	assert.equal(fitAdSize(-20), null);
});

test('a screen ad never takes a size wider than the window', async () => {
	const { AD_ASIDE_EXTRA, fitAdSize } = await loadAds();
	const tall = AD_ASIDE_EXTRA + 250;
	assert.equal(fitAdSize(tall, 300), '300x250');
	assert.equal(fitAdSize(tall, 299), null);
	assert.equal(fitAdSize(tall, 320), '300x250');
	assert.equal(fitAdSize(AD_ASIDE_EXTRA + 100, 319), null);
});

test('a box hidden while the loader arrives is not handed to it', async () => {
	const { adAsked, showAd } = await loadAds();
	const hidden = box();
	/** @type {any} */ (hidden).getClientRects = () => [];
	/** @type {any} */ (globalThis).ihtfyAds = { show: () => assert.fail('asked for a hidden box') };
	assert.equal(showAd(hidden, 'results/1') instanceof Promise, true);
	await placeAll();
	assert.equal(adAsked('results/1'), false);
});

test('adAsked is true once a box was handed to the loader under that key', async () => {
	const { adAsked, showAd } = await loadAds();
	assert.equal(adAsked('home/1'), false);
	showAd(box(), 'home/1');
	assert.equal(adAsked('home/1'), false);
	await placeAll();
	assert.equal(adAsked('home/1'), true);
});

/** Lets the stored token's check run: the loader arrives and answers `adFree`. */
const answerCheck = async (/** @type {() => Promise<unknown>} */ adFree) => {
	Object.assign(/** @type {any} */ (globalThis).ihtfyAds, { adFree });
	added.at(-1)?.dispatchEvent(new Event('load'));
	await tick();
};

test('with no token the purchase check ends at once and loads nothing', async () => {
	const { checkAdFree } = await loadAds();
	assert.equal(await checkAdFree(), null);
	assert.equal(added.length, 0);
});

test('the purchase check waits for the shared check, then gives its answer', async () => {
	storage['ihtfy-ad-free'] = 'x.y.z';
	const { checkAdFree } = await loadAds();
	/** @type {unknown} */
	let settled = 'pending';
	/** @type {(free: boolean) => void} */
	let answer = () => {};
	const check = checkAdFree().then((result) => (settled = result));
	await answerCheck(() => new Promise((resolve) => (answer = resolve)));
	assert.equal(settled, 'pending');
	answer(false);
	await check;
	assert.deepEqual(settled, { tokens: '["x.y.z"]', free: false });
});

test('a token the shared check accepts counts', async () => {
	storage['ihtfy-ad-free'] = 'x.y.z';
	const { checkAdFree } = await loadAds();
	const check = checkAdFree();
	await answerCheck(async () => true);
	assert.deepEqual(await check, { tokens: '["x.y.z"]', free: true });
});

test('a purchase check that cannot finish gives no answer', async () => {
	storage['ihtfy-ad-free'] = 'x.y.z';
	const { checkAdFree } = await loadAds();
	const failedLoad = checkAdFree();
	added[0].dispatchEvent(new Event('error'));
	assert.equal(await failedLoad, null);
	const failedCheck = checkAdFree();
	await answerCheck(async () => {
		throw new Error('The check broke');
	});
	assert.equal(await failedCheck, null);
});

test('the tokens held are the stored one and every cookie, in one order', async () => {
	const { adFreeTokens } = await loadAds();
	assert.equal(adFreeTokens(), '');
	storage['ihtfy-ad-free'] = 'b.b.b';
	cookie = 'ihtfy-ad-free=c.c.c; other=1; ihtfy-ad-free=a.a.a; ihtfy-ad-free=b.b.b';
	assert.equal(adFreeTokens(), '["a.a.a","b.b.b","c.c.c"]');
	cookie = 'ihtfy-ad-free=a.a.a; ihtfy-ad-free=c.c.c';
	assert.equal(adFreeTokens(), '["a.a.a","b.b.b","c.c.c"]');
	// One stored value with a space in it is not mistaken for two tokens.
	storage['ihtfy-ad-free'] = 'a.a.a c.c.c';
	cookie = '';
	assert.equal(adFreeTokens(), '["a.a.a c.c.c"]');
});

test('the answer is for the tokens held when the shared check starts', async () => {
	storage['ihtfy-ad-free'] = 'old.o.o';
	const { checkAdFree } = await loadAds();
	const check = checkAdFree();
	// A purchase lands while the loader is still on its way.
	cookie = 'ihtfy-ad-free=new.n.n';
	await answerCheck(async () => true);
	assert.deepEqual(await check, { tokens: '["new.n.n","old.o.o"]', free: true });
});

/** A loader with break support, recording the calls; `ask` holds the last break asked for. */
function breakLoader({ ready = true } = {}) {
	/** @type {{ calls: unknown[], ready: boolean, ask?: any, finish?: (showed: boolean) => void }} */
	const ads = { calls: [], ready };
	Object.assign(globalThis, {
		ihtfyAds: {
			show: (/** @type {unknown} */ _, /** @type {string} */ key) => ads.calls.push(key),
			prepareBreaks: (/** @type {unknown} */ options) => ads.calls.push(options),
			breakReady: () => ads.ready,
			adBreak: (/** @type {unknown} */ options) => {
				ads.ask = options;
				return new Promise((resolve) => (ads.finish = resolve));
			}
		}
	});
	return ads;
}
/** A game that records what a break does to it. */
const game = () => {
	/** @type {string[]} */
	const log = [];
	return {
		log,
		here: () => true,
		pause: () => log.push('pause'),
		resume: () => log.push('resume'),
		go: () => log.push('go')
	};
};

test("full-screen ads are prepared before the first box is shown, with the game's sound", async () => {
	const ads = breakLoader();
	const { showAd, setAdSound } = await loadAds();
	setAdSound(false);
	assert.deepEqual(ads.calls, []);
	showAd(box(), 'a');
	added[0].dispatchEvent(new Event('load'));
	await tick();
	assert.deepEqual(ads.calls, [{ sound: false }, 'a']);
	setAdSound(true);
	assert.deepEqual(ads.calls.at(-1), { sound: true });
});

test("a buyer's startup load prepares no full-screen ad", async () => {
	const ads = breakLoader();
	storage['ihtfy-ad-free'] = 'token';
	const { loadForBuyer } = await loadAds();
	loadForBuyer();
	added[0].dispatchEvent(new Event('load'));
	await tick();
	assert.deepEqual(ads.calls, []);
});

test('the next level starts at once with no loader, an older one, or no ad ready', async () => {
	const { breakThen, breakDue } = await loadAds();
	for (const loader of [undefined, { show() {} }, { breakReady: () => false }]) {
		Object.assign(globalThis, { ihtfyAds: loader });
		const g = game();
		breakThen(g);
		assert.equal(breakDue(), false);
		assert.deepEqual(g.log, ['go']);
	}
});

test('an ad pauses the game, then resumes it and goes on, once', async () => {
	const ads = breakLoader();
	const { breakThen } = await loadAds();
	const g = game();
	breakThen(g);
	breakThen(g);
	assert.deepEqual(g.log, []);
	ads.ask.beforeAd();
	assert.deepEqual(g.log, ['pause']);
	ads.ask.afterAd();
	ads.finish?.(true);
	await tick();
	assert.deepEqual(g.log, ['pause', 'resume', 'go']);
});

test('a break that shows no ad goes on without pausing', async () => {
	const ads = breakLoader();
	const { breakThen } = await loadAds();
	const g = game();
	breakThen(g);
	ads.finish?.(false);
	await tick();
	assert.deepEqual(g.log, ['go']);
});

test('a break no longer allowed as its ad starts is refused and goes on', async () => {
	const ads = breakLoader();
	const { breakThen } = await loadAds();
	const g = game();
	let allowed = true;
	breakThen({ ...g, allowed: () => allowed });
	allowed = false;
	assert.equal(ads.ask.beforeAd(), false);
	ads.finish?.(false);
	await tick();
	assert.deepEqual(g.log, ['go']);
});

/** A click on the game (or outside `#app`), on a button or beside one; true when it passed through. */
function click(button = true, inside = true) {
	const event = new Event('click', { cancelable: true });
	const target = {
		closest: (/** @type {string} */ s) => (s === '#app' ? (inside ? {} : null) : button ? {} : null)
	};
	Object.defineProperty(event, 'target', { value: target });
	let received = true;
	event.stopPropagation = () => (received = false);
	events.dispatchEvent(event);
	assert.equal(event.defaultPrevented, !received, 'a swallowed click opens no link either');
	return received;
}

test('when the ad does not cover the game, a later button press takes over', async () => {
	const ads = breakLoader();
	const { breakThen } = await loadAds();
	const g = game();
	now = 5000;
	breakThen(g);
	assert.equal(click(), false, 'no other button works while Google answers');
	ads.ask.beforeAd();
	now = 6900;
	assert.equal(click(), false);
	now = 7000;
	click(false);
	assert.deepEqual(g.log, ['pause']);
	assert.equal(click(), true);
	assert.deepEqual(g.log, ['pause', 'resume']);
	ads.ask.afterAd();
	ads.finish?.(true);
	await tick();
	assert.deepEqual(g.log, ['pause', 'resume']);
	ads.ready = false;
	breakThen(g);
	assert.deepEqual(g.log, ['pause', 'resume', 'go']);
});

test('a player who left before the ad started gets none', async () => {
	const ads = breakLoader();
	const { breakThen } = await loadAds();
	const g = { ...game(), here: () => false };
	breakThen(g);
	assert.equal(click(), true, 'the screen they went to works at once');
	assert.equal(ads.ask.beforeAd(), false);
	ads.finish?.(false);
	await tick();
	assert.deepEqual(g.log, []);
	assert.equal(click(), true);
});

test('leaving before an ad starts and tapping elsewhere clears the break and refuses a late start', async () => {
	const ads = breakLoader();
	const { breakThen } = await loadAds();
	let onResults = true;
	const g = { ...game(), here: () => onResults };
	breakThen(g);
	onResults = false;
	assert.equal(click(), true, 'taps inside #app work at once after leaving');
	onResults = true;
	assert.equal(ads.ask.beforeAd(), false, 'a released break refuses a late start');
	ads.finish?.(false);
	await tick();
	assert.deepEqual(g.log, []);
	ads.ready = false;
	breakThen(g);
	assert.deepEqual(g.log, ['go']);
});

test('leaving after an ad starts releases taps on the new screen and resumes audio at once', async () => {
	const ads = breakLoader();
	const { breakThen } = await loadAds();
	let onResults = true;
	const g = { ...game(), here: () => onResults };
	now = 5000;
	breakThen(g);
	ads.ask.beforeAd();
	assert.deepEqual(g.log, ['pause']);
	now = 5100;
	assert.equal(click(), false, 'taps on results stay blocked while still here');
	onResults = false;
	assert.equal(click(true, false), true, 'clicks outside #app pass through');
	assert.deepEqual(g.log, ['pause'], 'clicks outside #app keep audio silenced for the ad');
	assert.equal(click(false), true, 'taps inside #app work immediately after leaving');
	assert.deepEqual(g.log, ['pause', 'resume']);
	// Late ad callbacks after release must be safe no-ops.
	ads.ask.afterAd();
	ads.finish?.(true);
	await tick();
	assert.deepEqual(g.log, ['pause', 'resume']);
	// The released break does not block a later breakThen call.
	ads.ready = false;
	onResults = true;
	breakThen(g);
	assert.deepEqual(g.log, ['pause', 'resume', 'go']);
});

test('a blocker that answers with an empty loader does not break the sound setting', async () => {
	const { showAd, setAdSound } = await loadAds();
	Object.assign(globalThis, { ihtfyAds: undefined });
	const shows = showAd(box(), 'a');
	added[0].dispatchEvent(new Event('load'));
	assert.equal(await shows, false);
	setAdSound(false);
});

test('the results screen gets no box where a full-screen ad may follow', async () => {
	const { adForScreen } = await loadAds();
	const state = { buyer: false, played: true };
	assert.ok(adForScreen('results', state));
	assert.equal(adForScreen('results', { ...state, breakNext: true }), null);
});
