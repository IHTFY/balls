/**
 * Copies `value` without reading any `seconds` property, so a derived watch of Svelte state
 * doesn't run again on every clock tick. The keys come from Reflect.ownKeys because
 * Object.keys also looks up each property's descriptor, which Svelte counts as reading it.
 * @param {unknown} value
 * @returns {unknown}
 */
export function withoutSeconds(value) {
	if (value === null || typeof value !== 'object') return value;
	if (Array.isArray(value)) return value.map(withoutSeconds);
	/** @type {Record<string, unknown>} */
	const out = {};
	for (const key of /** @type {string[]} */ (Reflect.ownKeys(value))) {
		if (key === 'seconds') continue;
		out[key] = withoutSeconds(/** @type {Record<string, unknown>} */ (value)[key]);
	}
	return out;
}
