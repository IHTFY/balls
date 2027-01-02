import { expect, test } from '@playwright/test';
import { readFile, writeFile } from 'node:fs/promises';
import { open, results, solveBoard, waitForBoard } from './helpers.js';

const WORKER = new URL('../../dist/service-worker.js', import.meta.url);

/** @param {import('@playwright/test').Page} page */
async function waitForController(page) {
	await page.evaluate(() => navigator.serviceWorker.ready);
	await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
}

test('every precached file is served', async ({ request }) => {
	const source = await (await request.get('/service-worker.js')).text();
	const assets = JSON.parse(
		/** @type {RegExpMatchArray} */ (source.match(/const ASSETS = (\[[^\]]*\]);/))[1]
	);
	expect(assets).toContain('./');
	expect(assets).toContain('./manifest.webmanifest');
	expect(assets.some((/** @type {string} */ a) => /worker-.*\.js$/.test(a))).toBe(true);
	expect(assets.some((/** @type {string} */ a) => a.endsWith('.woff2'))).toBe(true);
	for (const asset of assets) expect((await request.get(asset)).status(), asset).toBe(200);
});

test('audio is cached on first use, not precached', async ({ page, browserName }) => {
	test.skip(
		browserName === 'webkit',
		'Playwright cannot emulate offline service workers in WebKit'
	);
	await page.goto('/');
	await waitForController(page);
	const source = await (await page.request.get('/service-worker.js')).text();
	const audio = JSON.parse(
		/** @type {RegExpMatchArray} */ (source.match(/const AUDIO = (\[[^\]]*\]);/))[1]
	);
	const ogg = audio.filter((/** @type {string} */ a) => a.endsWith('.ogg'));
	expect(ogg).toHaveLength(4);
	expect(source.match(/const ASSETS = (\[[^\]]*\]);/)?.[1]).not.toMatch(/\.(ogg|m4a)"/);
	const seconds = await page.evaluate(async (files) => {
		const ctx = new OfflineAudioContext(2, 48000, 48000);
		/** @type {number[]} */
		const out = [];
		for (const file of files) {
			const data = await (await fetch(file)).arrayBuffer();
			out.push((await ctx.decodeAudioData(data)).duration);
		}
		return out;
	}, ogg);
	// Music loops are 32 bars; the sprite holds every effect.
	for (const s of seconds) expect(s).toBeGreaterThan(30);
	const cached = await page.evaluate(async () => {
		const name = (await caches.keys()).find((k) => k.startsWith('balls-audio-'));
		if (!name) return [];
		return (await (await caches.open(name)).keys()).map((r) => new URL(r.url).pathname);
	});
	expect(cached.map((p) => p.replace(/^.*\//, './assets/')).sort()).toEqual([...ogg].sort());
});

test('the game installs, then loads and plays with no network', async ({
	page,
	context,
	browserName
}) => {
	test.skip(
		browserName === 'webkit',
		'Playwright cannot emulate offline service workers in WebKit'
	);
	await page.goto('/');
	await waitForController(page);
	await context.setOffline(true);
	await page.reload();
	await page.getByRole('button', { name: /Play.*Level 1/ }).click();
	await waitForBoard(page);
	await solveBoard(page);
	await expect(results(page)).toContainText('Level 1');
	// Puzzles come from the worker script, which must also load from the cache.
	await page.getByRole('button', { name: 'Next ›' }).click();
	await expect(page.locator('[data-state="playing"]')).toBeVisible();
});

test.describe('updates', () => {
	test.describe.configure({ mode: 'serial' });
	test.skip(
		({ browserName }) => browserName !== 'chromium',
		'One browser is enough to change the served files'
	);

	test('an installed app finds, downloads, and applies a new version in place', async ({
		page
	}) => {
		await open(page);
		await waitForController(page);
		await page.getByRole('button', { name: 'Settings' }).click();
		const build = page.getByText(/^Build /);
		await expect(build).toBeVisible();
		const before = /** @type {string} */ (await build.textContent()).replace('Build ', '');

		const original = await readFile(WORKER, 'utf8');
		// A same-length version keeps the static server's cached file size valid.
		const next = before.split('').reverse().join('');
		try {
			await writeFile(WORKER, original.replace(`"${before}"`, `"${next}"`));
			await page.getByRole('button', { name: 'Check for updates' }).click();
			await expect(page.getByRole('button', { name: 'Install update' })).toBeVisible();
			await page.getByRole('button', { name: 'Close' }).last().click();
			await expect(page.getByText('A new version is ready')).toBeVisible();
			const reloaded = page.waitForEvent('load');
			await page.getByRole('button', { name: 'Update', exact: true }).click();
			await reloaded;
			await page.getByRole('button', { name: 'Settings' }).click();
			await expect(page.getByText(`Build ${next}`)).toBeVisible();
		} finally {
			await writeFile(WORKER, original);
		}
	});

	test('applying an update in one tab does not reload another tab during a Blitz run', async ({
		page,
		context
	}) => {
		await open(page);
		await waitForController(page);
		await page.getByRole('button', { name: 'Settings' }).click();
		const build = page.getByText(/^Build /);
		await expect(build).toBeVisible();
		const before = /** @type {string} */ (await build.textContent()).replace('Build ', '');

		const blitzTab = await context.newPage();
		await open(blitzTab);
		await waitForController(blitzTab);
		await blitzTab.getByRole('button', { name: /Blitz/ }).click();
		await waitForBoard(blitzTab);
		let blitzReloaded = false;
		blitzTab.on('load', () => (blitzReloaded = true));

		const original = await readFile(WORKER, 'utf8');
		const next = before.split('').reverse().join('');
		try {
			await writeFile(WORKER, original.replace(`"${before}"`, `"${next}"`));
			await page.getByRole('button', { name: 'Check for updates' }).click();
			await expect(page.getByRole('button', { name: 'Install update' })).toBeVisible();
			const tabAReloaded = page.waitForEvent('load');
			await page.getByRole('button', { name: 'Install update' }).click();
			await tabAReloaded;
			await page.getByRole('button', { name: 'Settings' }).click();
			await expect(page.getByText(`Build ${next}`)).toBeVisible();

			// Wait until the new worker controls Tab B, confirming controllerchange fired there.
			await expect
				.poll(() =>
					blitzTab.evaluate(
						() =>
							new Promise((resolve) => {
								const channel = new MessageChannel();
								channel.port1.onmessage = ({ data }) => {
									resolve(String(data));
								};
								navigator.serviceWorker.controller?.postMessage({ type: 'VERSION' }, [
									channel.port2
								]);
							})
					)
				)
				.toBe(next);
			await expect(blitzTab.locator('[data-state="playing"]')).toBeVisible();
			expect(blitzReloaded).toBe(false);

			// Settings still shows the running build and offers Install update.
			await blitzTab.getByRole('button', { name: 'Settings' }).click();
			await expect(blitzTab.getByText(`Build ${before}`)).toBeVisible();
			await expect(blitzTab.getByRole('button', { name: 'Install update' })).toBeVisible();
			await blitzTab.getByRole('button', { name: 'Close' }).last().click();

			// Leaving Blitz shows the update prompt, which reloads Tab B into the new build.
			await blitzTab.getByRole('button', { name: 'Home' }).click();
			await expect(blitzTab.getByText('A new version is ready')).toBeVisible();
			const tabBReloaded = blitzTab.waitForEvent('load');
			await blitzTab.getByRole('button', { name: 'Update', exact: true }).click();
			await tabBReloaded;
			await blitzTab.getByRole('button', { name: 'Settings' }).click();
			await expect(blitzTab.getByText(`Build ${next}`)).toBeVisible();
		} finally {
			await writeFile(WORKER, original);
			await blitzTab.close();
		}
	});
});

test.describe('ads', () => {
	// Once the service worker controls the page, WebKit's requests skip page.route
	// and this test reached the real loader and AdSense.
	test.use({ serviceWorkers: 'block' });

	test('nothing loads from other sites until a game over, which asks only for the ad loader', async ({
		page,
		baseURL
	}) => {
		const origin = new URL(/** @type {string} */ (baseURL)).origin;
		/** @type {string[]} */
		const outside = [];
		page.on('request', (request) => {
			const url = new URL(request.url());
			if (!['data:', 'blob:'].includes(url.protocol) && url.origin !== origin)
				outside.push(request.url());
		});
		// Keep the test off the network: the loader fails, so the box stays empty.
		await page.route('https://ihtfy.com/ads/v1.js', (route) => route.abort());
		/** @type {string[]} */
		const violations = [];
		page.on('console', (m) => {
			if (/Content Security Policy|Content-Security-Policy/i.test(m.text()))
				violations.push(m.text());
		});
		const foreign = () =>
			page
				.locator('script[src], iframe, ins.adsbygoogle')
				.evaluateAll((els) =>
					els
						.map((el) => el.getAttribute('src') ?? el.tagName)
						.filter((src) => !src.startsWith('./') && !src.startsWith('/'))
				);
		await open(page, { unlocked: 3 });
		await page.getByRole('button', { name: /Level 3/ }).click();
		await waitForBoard(page);
		expect(outside).toEqual([]);
		expect(await foreign()).toEqual([]);
		expect(await page.locator('.ad-box').count()).toBe(0);

		await solveBoard(page);
		await expect(results(page)).toContainText('Level 3');
		await expect(page.getByText('Advertisements', { exact: true })).toBeVisible();
		await expect.poll(() => outside).toEqual(['https://ihtfy.com/ads/v1.js']);
		expect(violations).toEqual([]);
		// The failed loader's script tag is removed again.
		await expect.poll(foreign).toEqual([]);
		await expect(page.locator('.ad-box')).toBeEmpty();
	});
});

test('the more games link opens the games list in a new tab', async ({ page }) => {
	await open(page);
	const link = page.getByRole('link', { name: 'More games' });
	await expect(link).toHaveAttribute('href', 'https://ihtfy.com/projects/');
	await expect(link).toHaveAttribute('target', '_blank');
});
