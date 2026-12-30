import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const policy = html.match(/http-equiv="Content-Security-Policy"\s+content="([^"]*)"/)?.[1] ?? '';

test('the policy allows each inline script by its hash', () => {
	const scriptSrc = policy.split(';').find((d) => d.trim().startsWith('script-src')) ?? '';
	const inline = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)]
		.filter((m) => !/\ssrc=/.test(m[1]))
		// The HTML parser turns CRLF into LF before the browser hashes a script.
		.map((m) => m[2].replaceAll('\r\n', '\n'));
	assert.ok(inline.length > 0);
	for (const body of inline) {
		const hash = createHash('sha256').update(body).digest('base64');
		assert.ok(scriptSrc.includes(`'sha256-${hash}'`), `script-src lacks 'sha256-${hash}'`);
	}
});

// Test ads never use the last two, so nothing else notices when they go missing.
test('the policy allows every host AdSense frames an ad from', () => {
	const frames = policy.match(/frame-src ([^;]*)/)?.[1].split(' ') ?? [];
	for (const host of [
		'googleads.g.doubleclick.net',
		'tpc.googlesyndication.com',
		'*.safeframe.googlesyndication.com'
	])
		assert.ok(frames.includes(`https://${host}`), `frame-src lacks ${host}`);
});
