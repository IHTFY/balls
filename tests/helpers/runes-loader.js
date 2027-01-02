import { registerHooks } from 'node:module';
import { compileModule } from 'svelte/compiler';

registerHooks({
	// Importing a state module as `…?copy=2` loads it apart from the plain one, as a second open
	// copy of the game does. The state modules it imports are then that copy's own too.
	resolve(specifier, context, nextResolve) {
		const resolved = nextResolve(specifier, context);
		const copy = new URL(context.parentURL ?? 'file:///').search;
		if (!copy || !resolved.url.endsWith('.svelte.js')) return resolved;
		return { ...resolved, url: resolved.url + copy };
	},
	load(url, context, nextLoad) {
		const result = nextLoad(url, context);
		if (!url.includes('/src/') || !new URL(url).pathname.endsWith('.svelte.js')) return result;
		const source = (
			typeof result.source === 'string' ? result.source : new TextDecoder().decode(result.source)
		).replaceAll('import.meta.env.DEV', 'false');
		return {
			...result,
			source: compileModule(source, {
				filename: new URL(url).pathname,
				generate: 'client',
				dev: false
			}).js.code
		};
	}
});
Object.defineProperty(globalThis, 'window', { value: new EventTarget(), configurable: true });
/** @type {Map<string, string>} */
const values = new Map();
Object.defineProperty(globalThis, 'localStorage', {
	value: {
		getItem: (/** @type {string} */ key) => values.get(key) ?? null,
		setItem: (/** @type {string} */ key, /** @type {string | number} */ value) =>
			values.set(key, String(value)),
		removeItem: (/** @type {string} */ key) => values.delete(key)
	},
	configurable: true
});
