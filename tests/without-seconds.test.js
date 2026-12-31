import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultProfile } from '../src/lib/game/profile.js';
import { withoutSeconds } from '../src/lib/game/without-seconds.js';

/**
 * Wraps an object tree in proxies that record every property read and throw if `seconds` is read.
 * Like Svelte's state proxies, they count looking up a property's descriptor as reading it.
 * @template {object} T
 * @param {T} target
 * @param {string[]} reads
 * @returns {T}
 */
function forbidSecondsRead(target, reads) {
	return new Proxy(target, {
		get(obj, prop, receiver) {
			if (prop === 'seconds') throw new Error('seconds property was read');
			if (typeof prop === 'string') reads.push(prop);
			/** @type {unknown} */
			const value = Reflect.get(obj, prop, receiver);
			return value !== null && typeof value === 'object' ? forbidSecondsRead(value, reads) : value;
		},
		getOwnPropertyDescriptor(obj, prop) {
			if (prop === 'seconds') throw new Error('seconds property was read');
			return Reflect.getOwnPropertyDescriptor(obj, prop);
		}
	});
}

test('withoutSeconds skips every seconds property without reading it', () => {
	const profile = {
		...defaultProfile(),
		stats: { ...defaultProfile().stats, seconds: 42, moves: 7 },
		daily: {
			...defaultProfile().daily,
			done: { '2026-12-25': { moves: 12, stars: 3, seconds: 99 } }
		},
		saved: {
			mode: 'level',
			game: { moves: 3, seconds: 18, tubes: [[{ id: 1, color: 0, hidden: false }]] }
		},
		nestedList: [{ seconds: 5, label: 'a' }]
	};

	/** @type {string[]} */
	const reads = [];
	const proxy = forbidSecondsRead(profile, reads);

	// Control check: JSON.stringify with a replacer reads `seconds` before invoking the replacer.
	assert.throws(
		() =>
			JSON.stringify(proxy, (key, /** @type {unknown} */ value) => (key === 'seconds' ? 0 : value)),
		/seconds property was read/
	);

	const stripped = withoutSeconds(proxy);
	assert.equal(reads.includes('seconds'), false);
	assert.deepEqual(stripped, {
		...defaultProfile(),
		stats: Object.fromEntries(
			Object.entries({ ...defaultProfile().stats, moves: 7 }).filter(([k]) => k !== 'seconds')
		),
		daily: {
			...defaultProfile().daily,
			done: { '2026-12-25': { moves: 12, stars: 3 } }
		},
		saved: {
			mode: 'level',
			game: { moves: 3, tubes: [[{ id: 1, color: 0, hidden: false }]] }
		},
		nestedList: [{ label: 'a' }]
	});
});

test('serialized output ignores clock ticks but reflects non-clock changes', () => {
	const profile = {
		...defaultProfile(),
		saved: { mode: 'level', game: { moves: 4, seconds: 10 } }
	};
	const before = JSON.stringify(withoutSeconds(profile));

	profile.stats.seconds += 1;
	profile.saved.game.seconds += 1;
	assert.equal(JSON.stringify(withoutSeconds(profile)), before);

	profile.saved.game.moves += 1;
	assert.notEqual(JSON.stringify(withoutSeconds(profile)), before);
});

test('withoutSeconds returns primitives and null unchanged', () => {
	assert.equal(withoutSeconds(null), null);
	assert.equal(withoutSeconds(undefined), undefined);
	assert.equal(withoutSeconds(0), 0);
	assert.equal(withoutSeconds('seconds'), 'seconds');
	assert.equal(withoutSeconds(true), true);
	assert.deepEqual(withoutSeconds([1, null, { seconds: 2, ok: true }]), [1, null, { ok: true }]);
});
