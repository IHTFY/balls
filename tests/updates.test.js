import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import './helpers/runes-loader.js';

/** @typedef {typeof import('../src/lib/state/updates.svelte.js')} UpdatesModule */
/**
 * @typedef {EventTarget & {
 *   state: ServiceWorkerState,
 *   messages: unknown[],
 *   postMessage: (msg: unknown) => void
 * }} FakeWorker
 */
/**
 * @typedef {EventTarget & {
 *   waiting: FakeWorker | null,
 *   installing: FakeWorker | null,
 *   active: FakeWorker | null,
 *   update: () => Promise<void>
 * }} FakeRegistration
 */
/**
 * @typedef {EventTarget & {
 *   controller: FakeWorker | null,
 *   register: () => Promise<FakeRegistration>,
 *   ready: Promise<FakeRegistration>
 * }} FakeServiceWorkerContainer
 */

let imports = 0;

/** Creates a fake waiting service worker that records messages sent to it. */
function fakeWorker() {
	/** @type {unknown[]} */
	const messages = [];
	/** @type {FakeWorker} */
	const worker = Object.assign(new EventTarget(), {
		state: /** @type {ServiceWorkerState} */ ('installed'),
		messages,
		postMessage: (/** @type {unknown} */ msg) => {
			messages.push(msg);
		}
	});
	return worker;
}

/**
 * Fake ServiceWorkerContainer + registration so tests can drive waiting workers and controllerchange.
 * @param {{ controlled?: boolean, waiting?: FakeWorker | null }} [options]
 */
function setup({ controlled = true, waiting = null } = {}) {
	let reloads = 0;
	const docEvents = new EventTarget();
	const winEvents = new EventTarget();

	/** @type {FakeRegistration} */
	const reg = Object.assign(new EventTarget(), {
		waiting,
		installing: null,
		active: null,
		update: () => Promise.resolve()
	});

	/** @type {FakeServiceWorkerContainer} */
	const sw = Object.assign(new EventTarget(), {
		controller: controlled ? fakeWorker() : null,
		register: () => Promise.resolve(reg),
		ready: Promise.resolve(reg)
	});

	Object.defineProperty(globalThis, 'navigator', {
		value: { serviceWorker: sw, onLine: true },
		configurable: true
	});
	Object.defineProperty(globalThis, 'location', {
		value: {
			reload: () => {
				reloads++;
			}
		},
		configurable: true
	});
	Object.defineProperty(globalThis, 'document', {
		value: Object.assign(docEvents, { visibilityState: 'visible' }),
		configurable: true
	});
	Object.defineProperty(globalThis, 'window', { value: winEvents, configurable: true });
	globalThis.addEventListener = winEvents.addEventListener.bind(winEvents);

	return {
		sw,
		reg,
		get reloads() {
			return reloads;
		},
		/** @returns {Promise<UpdatesModule>} */
		load() {
			return /** @type {Promise<UpdatesModule>} */ (
				import(`../src/lib/state/updates.svelte.js?copy=${String(++imports)}`)
			);
		}
	};
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

beforeEach(() => {
	mock.timers.enable({ apis: ['setInterval'] });
});

afterEach(() => {
	mock.timers.reset();
});

test('controllerchange from another tab does not reload this tab and marks the update ready to reload', async () => {
	const waiting = fakeWorker();
	const env = setup({ controlled: true, waiting });
	const { updates, registerServiceWorker } = await env.load();

	registerServiceWorker();
	await settle();
	assert.equal(updates.waiting, waiting);
	assert.equal(updates.ready, true);

	// Another tab triggered SKIP_WAITING: the worker activates and takes control of this tab.
	env.reg.waiting = null;
	env.sw.controller = waiting;
	env.sw.dispatchEvent(new Event('controllerchange'));

	assert.equal(env.reloads, 0, 'a tab that did not ask for the update must not reload');
	assert.equal(updates.waiting, null);
	assert.equal(updates.reloadPending, true);
	assert.equal(updates.ready, true);

	// Once the player taps Update or Install here, this tab reloads into the new worker.
	updates.apply();
	assert.equal(env.reloads, 1);
	updates.apply();
	assert.equal(env.reloads, 1, 'a second click does not trigger a second reload');
});

test('clicking Update in this tab sends SKIP_WAITING and reloads when controllerchange fires', async () => {
	const waiting = fakeWorker();
	const env = setup({ controlled: true, waiting });
	const { updates, registerServiceWorker } = await env.load();

	registerServiceWorker();
	await settle();
	updates.apply();
	assert.deepEqual(waiting.messages, [{ type: 'SKIP_WAITING' }]);
	assert.equal(env.reloads, 0);

	env.reg.waiting = null;
	env.sw.controller = waiting;
	env.sw.dispatchEvent(new Event('controllerchange'));
	assert.equal(env.reloads, 1);
});

test('first install claim neither reloads nor marks reloadPending', async () => {
	const env = setup({ controlled: false });
	const { updates, registerServiceWorker } = await env.load();

	registerServiceWorker();
	await settle();
	env.sw.controller = fakeWorker();
	env.sw.dispatchEvent(new Event('controllerchange'));

	assert.equal(env.reloads, 0);
	assert.equal(updates.reloadPending, false);
	assert.equal(updates.ready, false);
});

test('a newer waiting worker takes precedence over reloadPending when the player clicks Update', async () => {
	const v2 = fakeWorker();
	const v3 = fakeWorker();
	const env = setup({ controlled: true, waiting: v2 });
	const { updates, registerServiceWorker } = await env.load();

	registerServiceWorker();
	await settle();

	// Another tab activates v2 while this tab stays open.
	env.reg.waiting = null;
	env.sw.controller = v2;
	env.sw.dispatchEvent(new Event('controllerchange'));
	assert.equal(env.reloads, 0);
	assert.equal(updates.reloadPending, true);

	// Later, v3 finishes installing before this tab has reloaded.
	env.reg.installing = v3;
	env.reg.waiting = v3;
	v3.state = 'installing';
	env.reg.dispatchEvent(new Event('updatefound'));
	v3.state = 'installed';
	v3.dispatchEvent(new Event('statechange'));
	assert.equal(updates.waiting, v3);

	// Clicking Update promotes v3 and reloads once v3 takes control.
	updates.apply();
	assert.deepEqual(v3.messages, [{ type: 'SKIP_WAITING' }]);
	assert.equal(env.reloads, 0);
	env.reg.waiting = null;
	env.sw.controller = v3;
	env.sw.dispatchEvent(new Event('controllerchange'));
	assert.equal(env.reloads, 1);
});
