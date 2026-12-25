/**
 * Copies `value` without reading any `seconds` property, so 1 Hz clock ticks
 * never subscribe a derived watch to Svelte's fine-grained proxy signals.
 * @param {unknown} value
 * @returns {unknown}
 */
export function withoutSeconds(value) {
	if (value === null || typeof value !== 'object') return value;
	if (Array.isArray(value)) return value.map(withoutSeconds);
	/** @type {Record<string, unknown>} */
	const out = {};
	for (const key of Object.keys(value)) {
		if (key === 'seconds') continue;
		out[key] = withoutSeconds(/** @type {Record<string, unknown>} */ (value)[key]);
	}
	return out;
}
