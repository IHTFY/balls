import { expect, test } from '@playwright/test';
import { open, results, solveBoard, waitForBoard } from './helpers.js';

// A stand-in for the shared loader: it fills the box with an ad-sized element and
// adds the "Remove ads" link beside Privacy as the real one does, and nothing
// reaches the network.
const loader = (adFree = 'async () => false') => `window.ihtfyAds = { show(box) {
	(window.__shows ??= []).push(box.dataset.adSize);
	const aside = box.closest('aside');
	const privacy = [...aside.querySelectorAll('a[href]')].find((a) => a.pathname === '/privacy/');
	if (privacy && !aside.textContent.includes('Remove ads')) {
		const row = document.createElement('span');
		row.style.whiteSpace = 'nowrap';
		const link = privacy.cloneNode(false);
		link.href = 'https://ihtfy.com/ad-free/';
		link.textContent = 'Remove ads';
		privacy.replaceWith(row);
		row.append(privacy, ' · ', link);
	}
	const [w, h] = (box.dataset.adSize || '300x250').split('x');
	const ins = document.createElement('ins');
	ins.className = 'adsbygoogle';
	ins.style.cssText = 'display:inline-block;width:' + w + 'px;height:' + h + 'px';
	box.append(ins);
}, adFree: ${adFree} };`;

test.use({ serviceWorkers: 'block' });

/**
 * @param {import('@playwright/test').Page} page
 * @param {string} [adFree] the loader's purchase check, as source: a stand-in for the real one
 */
async function stubLoader(page, adFree) {
	/** @type {string[]} */
	const requested = [];
	await page.route('https://ihtfy.com/ads/v1.js', (route) => {
		requested.push(route.request().url());
		return route.fulfill({ contentType: 'text/javascript', body: loader(adFree) });
	});
	return requested;
}

/** Solves level 1 and waits for the results screen and its ad. */
async function finishLevel(/** @type {import('@playwright/test').Page} */ page) {
	await page.getByRole('button', { name: /Play.*Level 1/ }).click();
	await waitForBoard(page);
	await solveBoard(page);
	await expect(results(page)).toBeVisible();
	await expect(page.locator('.ad-box ins.adsbygoogle')).toHaveCount(1);
}

/**
 * Positions, in CSS px, of the ad box and the gap to the nearest button, link, or input.
 * @param {import('@playwright/test').Page} page
 */
const measure = (page) =>
	page.evaluate(() => {
		const box = /** @type {HTMLElement} */ (document.querySelector('.ad-box'));
		const r = box.getBoundingClientRect();
		let gap = Infinity;
		for (const el of document.querySelectorAll('button, a[href], input')) {
			if (!el.getClientRects().length || box.contains(el)) continue;
			const c = el.getBoundingClientRect();
			const dx = Math.max(c.left - r.right, r.left - c.right, 0);
			const dy = Math.max(c.top - r.bottom, r.top - c.bottom, 0);
			gap = Math.min(gap, Math.hypot(dx, dy));
		}
		return {
			left: r.left,
			top: r.top,
			right: r.right,
			bottom: r.bottom,
			gap,
			size: box.dataset.adSize,
			boxes: document.querySelectorAll('.ad-box').length
		};
	});

/**
 * Records layout shifts that move the ad aside or anything in the results below it.
 * @param {import('@playwright/test').Page} page
 */
const watchShifts = (page) =>
	page.addInitScript(() => {
		/** @type {any} */ (window).__shifts = [];
		new PerformanceObserver((list) => {
			for (const e of /** @type {any[]} */ (list.getEntries()))
				if (!e.hadRecentInput)
					for (const s of e.sources) {
						const el = s.node?.nodeType === 1 ? s.node : s.node?.parentElement;
						if (el?.closest('.ad, .details'))
							/** @type {any} */ (window).__shifts.push(el.className || el.tagName);
					}
		}).observe({ type: 'layout-shift', buffered: true });
	});

const adShifts = (/** @type {import('@playwright/test').Page} */ page) =>
	page.evaluate(() => /** @type {any} */ (window).__shifts);

const SIZES = [
	{ width: 360, height: 640 },
	{ width: 390, height: 750 },
	{ width: 412, height: 800 },
	{ width: 1280, height: 800 }
];

for (const viewport of SIZES) {
	test(`${viewport.width}×${viewport.height}: the results ad, the result, and the main button are all in view`, async ({
		page
	}) => {
		await page.setViewportSize(viewport);
		const requested = await stubLoader(page);
		await open(page);
		await page.goto('/?adtest=on');
		// Nothing ad-related before a game ends, not even on the home screen.
		expect(requested).toEqual([]);
		await expect(page.locator('.ad-box')).toHaveCount(0);
		await finishLevel(page);

		const box = await measure(page);
		expect(box.boxes).toBe(1);
		expect(box.size).toBe('300x250');
		expect(box.left).toBeGreaterThanOrEqual(0);
		expect(box.right).toBeLessThanOrEqual(viewport.width);
		expect(box.top).toBeGreaterThanOrEqual(0);
		expect(box.bottom).toBeLessThanOrEqual(viewport.height);
		expect(box.gap).toBeGreaterThanOrEqual(50);
		await expect(page.getByText('Advertisements', { exact: true })).toBeVisible();
		await expect(page.getByRole('link', { name: 'Remove ads' })).toBeVisible();
		// The result and the main button are on screen without scrolling, above the box.
		for (const target of [results(page).getByRole('heading'), page.locator('.actions .primary')]) {
			const at = /** @type {NonNullable<Awaited<ReturnType<typeof target.boundingBox>>>} */ (
				await target.boundingBox()
			);
			expect(at.y).toBeGreaterThanOrEqual(0);
			expect(at.y + at.height).toBeLessThanOrEqual(box.top);
		}
		await expect(results(page).getByLabel('3 of 3 stars')).toBeVisible();
		// A screen, not a dialog or a pinned element.
		await expect(page.getByRole('dialog')).toHaveCount(0);
		expect(await page.locator('.ad').evaluate((el) => getComputedStyle(el).position)).toBe(
			'static'
		);
		// The play board is not showing: one ad on screen at a time.
		await expect(page.locator('[data-tube]').first()).toBeHidden();
		expect(requested).toEqual(['https://ihtfy.com/ads/v1.js']);
	});
}

test('the ad box causes no layout shift when it appears on the results screen', async ({
	page
}) => {
	await page.setViewportSize({ width: 360, height: 640 });
	await stubLoader(page);
	await watchShifts(page);
	await open(page);
	await finishLevel(page);
	await page.waitForTimeout(500);
	expect(await adShifts(page)).toEqual([]);
});

test('the home screen gets an ad after a game only where one fits', async ({ page }) => {
	await page.setViewportSize({ width: 412, height: 800 });
	await stubLoader(page);
	await watchShifts(page);
	await open(page);
	await finishLevel(page);
	await page.getByRole('button', { name: 'Levels' }).click();
	// The level map scrolls, so it gets none, and the results ad is gone with its screen.
	await expect(page.getByRole('button', { name: 'Back' })).toBeVisible();
	await expect(page.locator('.ad-box')).toHaveCount(0);
	await page.getByRole('button', { name: 'Back' }).click();
	await expect(page.locator('.ad-box ins.adsbygoogle')).toHaveCount(1);
	const box = await measure(page);
	expect(box.size).toBe('320x50');
	expect(box.top).toBeGreaterThanOrEqual(0);
	expect(box.bottom).toBeLessThanOrEqual(800);
	expect(box.gap).toBeGreaterThanOrEqual(50);
	expect(await adShifts(page)).toEqual([]);
	// A dialog over the screen takes the ad away, and it does not come back for this game.
	await page.getByRole('button', { name: 'Help' }).click();
	await expect(page.getByRole('dialog')).toBeVisible();
	await expect(page.locator('.ad-box')).toHaveCount(0);
	await page.keyboard.press('Escape');
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(page.locator('.ad-box')).toHaveCount(0);
});

/** Whether the effects layer (confetti, sparks) is showing, or with `flying`, has anything to show. */
const effectsShown = (/** @type {import('@playwright/test').Page} */ page, flying = false) =>
	page.evaluate((flying) => {
		const fx = [...document.querySelectorAll('canvas')].find(
			(c) => getComputedStyle(c).zIndex === '70'
		);
		if (!fx) throw new Error('The effects canvas is missing');
		return flying ? !fx.hidden : fx.checkVisibility({ visibilityProperty: true });
	}, flying);

test('win confetti stops at the results screen, so none reaches the home screen ad', async ({
	page
}) => {
	await page.setViewportSize({ width: 412, height: 800 });
	await stubLoader(page);
	await open(page);
	await finishLevel(page);
	// The confetti lives for over 2 s after the win, longer than the wait for this screen.
	expect(await effectsShown(page, true)).toBe(false);
	await page.getByRole('button', { name: 'Levels' }).click();
	await page.getByRole('button', { name: 'Back' }).click();
	await expect(page.locator('.ad-box ins.adsbygoogle')).toHaveCount(1);
	expect(await effectsShown(page)).toBe(false);
});

test('leaving a won puzzle before its results takes the confetti with it', async ({ page }) => {
	await page.setViewportSize({ width: 412, height: 800 });
	await stubLoader(page);
	await open(page);
	await page.getByRole('button', { name: /Play.*Level 1/ }).click();
	await waitForBoard(page);
	await solveBoard(page);
	await page.goBack();
	await expect(page.getByRole('button', { name: /Play.*Level 2/ })).toBeVisible();
	// Past the moment the win's confetti starts.
	await page.waitForTimeout(700);
	expect(await effectsShown(page)).toBe(false);
});

test('leaving a won puzzle while its confetti falls takes the confetti with it', async ({
	page
}) => {
	await page.clock.install();
	await page.setViewportSize({ width: 412, height: 800 });
	// A buyer: no home screen ad box clears the effects, so leaving the puzzle has to.
	await stubLoader(page, 'async () => true');
	await page.addInitScript(() => localStorage.setItem('ihtfy-ad-free', 'x.y.z'));
	await open(page);
	await page.getByRole('button', { name: /Play.*Level 1/ }).click();
	await waitForBoard(page);
	// From here time moves only when the test moves it, however slow the browser is.
	await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
	await solveBoard(page);
	await expect(page.locator('[data-state="won"]')).toBeVisible();
	// The confetti starts 0.45 s after the win and the results screen opens at 1.3 s.
	await page.clock.runFor(700);
	expect(await effectsShown(page, true)).toBe(true);
	await page.goBack();
	await expect(page.getByRole('button', { name: /Play.*Level 2/ })).toBeVisible();
	expect(await effectsShown(page, true)).toBe(false);
	await page.clock.runFor(1_000);
	expect(await effectsShown(page)).toBe(false);
});

test('sparks from a gift opened just before the home screen ad shows go when it shows', async ({
	page
}) => {
	await page.clock.install({ time: new Date('2026-06-15T12:00:00') });
	await page.setViewportSize({ width: 412, height: 800 });
	await stubLoader(page);
	await open(page, {
		coins: 0,
		gift: { last: '2020-01-01', streak: 3 },
		stats: { solved: 1 },
		achievements: { first: '2026-01-01' }
	});
	await page
		.getByRole('dialog', { name: 'Daily gift' })
		.getByRole('button', { name: 'Close' })
		.click();
	await finishLevel(page);
	await page.getByRole('button', { name: 'Levels' }).click();
	await page.getByRole('button', { name: 'Back' }).click();
	// The gift button floats over the bottom, so the box waits for the gift.
	await expect(page.getByRole('button', { name: /Play.*Level 2/ })).toBeVisible();
	await expect(page.locator('.ad-box')).toHaveCount(0);
	await page.getByRole('button', { name: 'Open your daily gift' }).click();
	// Time stands still from here, so the sparks are still flying when the box shows.
	await page.clock.pauseAt(new Date('2026-06-15T12:30:00'));
	await page.getByRole('button', { name: 'Open gift' }).click();
	expect(await effectsShown(page, true)).toBe(true);
	await page.getByRole('button', { name: 'Collect' }).click();
	await expect(page.locator('.ad-box')).toHaveCount(1);
	expect(await effectsShown(page, true)).toBe(false);
});

test('Blitz confetti keeps falling as the next board drops in', async ({ page }) => {
	await page.clock.install();
	await page.setViewportSize({ width: 412, height: 800 });
	await open(page, { settings: { music: false } });
	await page.getByRole('button', { name: /Blitz/ }).click();
	await waitForBoard(page);
	// From here time moves only when the test moves it, however slow the browser is.
	await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
	await solveBoard(page);
	await expect(page.locator('[data-state="won"]')).toBeVisible();
	// The next board loads 0.9 s after the win; its confetti lives for over 2 s.
	await page.clock.runFor(1_500);
	await expect(page.locator('[data-state="playing"]')).toBeVisible();
	expect(await effectsShown(page, true)).toBe(true);
});

test('the home screen gets no ad before a game ends', async ({ page }) => {
	const requested = await stubLoader(page);
	await page.setViewportSize({ width: 412, height: 800 });
	await open(page);
	await page.getByRole('button', { name: /Daily/ }).click();
	await expect(page.locator('.ad-box')).toHaveCount(0);
	await page.getByRole('button', { name: 'Home' }).click();
	await expect(page.getByRole('button', { name: /Play.*Level 1/ })).toBeVisible();
	await expect(page.locator('.ad-box')).toHaveCount(0);
	expect(requested).toEqual([]);
});

for (const viewport of SIZES.slice(0, 2)) {
	test(`${viewport.width}×${viewport.height}: the home screen after a game gets no box when no size fits`, async ({
		page
	}) => {
		await page.setViewportSize(viewport);
		await stubLoader(page);
		await open(page);
		await finishLevel(page);
		await page.getByRole('button', { name: 'Levels' }).click();
		await page.getByRole('button', { name: 'Back' }).click();
		await expect(page.locator('nav.links')).toBeVisible();
		await expect(page.locator('.ad-box')).toHaveCount(0);
		await expect(page.getByText('Advertisements')).toHaveCount(0);
	});
}

test('with the play ad beside the puzzle, the results screen adds no second box', async ({
	page
}) => {
	await page.setViewportSize({ width: 1600, height: 900 });
	await stubLoader(page);
	await open(page);
	await page.getByRole('button', { name: /Play.*Level 1/ }).click();
	await waitForBoard(page);
	await solveBoard(page);
	await expect(results(page)).toBeVisible();
	await expect(page.locator('.ad-box')).toHaveCount(1);
	expect(await page.locator('.ad-box').getAttribute('data-ad-size')).toBe('300x600');
	await expect(results(page).locator('.ad-box')).toHaveCount(0);
});

test('no screen but the results screen and the home screen ever holds a box', async ({ page }) => {
	await page.setViewportSize({ width: 412, height: 800 });
	await stubLoader(page);
	await open(page);
	await finishLevel(page);
	for (const name of ['Levels']) await page.getByRole('button', { name }).click();
	await page.getByRole('button', { name: 'Back' }).click();
	for (const name of ['Shop', 'Stats', /^\d+\/\d+$/]) {
		await page.locator('nav.links').getByRole('button', { name }).click();
		await expect(page.getByRole('button', { name: 'Back' })).toBeVisible();
		await expect(page.locator('.ad-box')).toHaveCount(0);
		await page.getByRole('button', { name: 'Back' }).click();
	}
	await page.getByRole('button', { name: /Play|Continue/ }).click();
	await waitForBoard(page);
	await expect(page.locator('.ad-box')).toHaveCount(0);
});

test('a buyer gets no box and no reserved space', async ({ page }) => {
	await page.setViewportSize({ width: 412, height: 800 });
	await stubLoader(page, 'async () => true');
	await page.addInitScript(() => localStorage.setItem('ihtfy-ad-free', 'x.y.z'));
	await open(page);
	await page.getByRole('button', { name: /Play.*Level 1/ }).click();
	await waitForBoard(page);
	await solveBoard(page);
	await expect(results(page)).toBeVisible();
	await expect(page.locator('aside, .ad-box')).toHaveCount(0);
	await expect(page.getByText('Advertisements')).toHaveCount(0);
});

/** A purchase check that stays pending until the test settles it. */
const PENDING = `() => new Promise((resolve) => { window.__settle = resolve; })`;

/** @param {import('@playwright/test').Page} page */
const holdToken = (page) =>
	page.addInitScript(() => localStorage.setItem('ihtfy-ad-free', 'x.y.z'));

/** @param {import('@playwright/test').Page} page @param {boolean} free */
const settle = (page, free) =>
	page.evaluate((value) => /** @type {any} */ (window).__settle(value), free);

test('a token that fails the purchase check gets its results box once the check ends', async ({
	page
}) => {
	await page.setViewportSize({ width: 412, height: 800 });
	await stubLoader(page, PENDING);
	await holdToken(page);
	await open(page);
	await page.getByRole('button', { name: /Play.*Level 1/ }).click();
	await waitForBoard(page);
	await solveBoard(page);
	await expect(results(page)).toBeVisible();
	// While the check is pending the space stays collapsed.
	await expect(page.locator('aside, .ad-box')).toHaveCount(0);
	await settle(page, false);
	await expect(page.locator('.ad-box ins.adsbygoogle')).toHaveCount(1);
	expect((await measure(page)).bottom).toBeLessThanOrEqual(800);
});

test('a token that passes the purchase check keeps every box away', async ({ page }) => {
	await page.setViewportSize({ width: 412, height: 800 });
	await stubLoader(page, PENDING);
	await holdToken(page);
	await open(page);
	await page.getByRole('button', { name: /Play.*Level 1/ }).click();
	await waitForBoard(page);
	await solveBoard(page);
	await expect(results(page)).toBeVisible();
	await settle(page, true);
	await page.waitForTimeout(300);
	await expect(page.locator('aside, .ad-box')).toHaveCount(0);
});

test('a token that fails the purchase check gets the ad beside the puzzle on a wide screen', async ({
	page
}) => {
	await page.setViewportSize({ width: 1600, height: 900 });
	await stubLoader(page, PENDING);
	await holdToken(page);
	await open(page);
	await page.getByRole('button', { name: /Play.*Level 1/ }).click();
	await waitForBoard(page);
	await expect(page.locator('aside, .ad-box')).toHaveCount(0);
	await settle(page, false);
	await expect(page.locator('.ad-box ins.adsbygoogle')).toHaveCount(1);
	expect(await page.locator('.ad-box').getAttribute('data-ad-size')).toBe('300x600');
});

test('turning a phone on its side hides a results box that no longer fits, and asks for no new one', async ({
	page
}) => {
	await page.setViewportSize({ width: 360, height: 568 });
	await stubLoader(page);
	await open(page);
	await finishLevel(page);
	expect((await measure(page)).size).toBe('320x100');
	await page.setViewportSize({ width: 568, height: 360 });
	await expect(page.locator('.ad')).toBeHidden();
	await expect(page.getByRole('button', { name: 'Next ›' })).toBeVisible();
	await page.setViewportSize({ width: 360, height: 568 });
	await expect(page.locator('.ad-box ins.adsbygoogle')).toBeVisible();
	expect(await page.evaluate(() => /** @type {any} */ (window).__shows)).toHaveLength(1);
});

test('a phone that finishes a level on its side gets the box when it is turned upright', async ({
	page
}) => {
	await page.setViewportSize({ width: 568, height: 320 });
	await stubLoader(page);
	await open(page);
	await page.getByRole('button', { name: /Play.*Level 1/ }).click();
	await waitForBoard(page);
	await solveBoard(page);
	await expect(results(page)).toBeVisible();
	await expect(page.locator('.ad-box')).toHaveCount(0);
	await page.setViewportSize({ width: 360, height: 640 });
	await expect(page.locator('.ad-box ins.adsbygoogle')).toBeVisible();
	expect((await measure(page)).bottom).toBeLessThanOrEqual(640);
});

test('narrowing the window hides a box wider than it, and widening brings it back', async ({
	page
}) => {
	await page.setViewportSize({ width: 360, height: 800 });
	await stubLoader(page);
	await open(page);
	await finishLevel(page);
	expect((await measure(page)).size).toBe('300x250');
	await page.setViewportSize({ width: 280, height: 800 });
	await expect(page.locator('.ad')).toBeHidden();
	await page.setViewportSize({ width: 360, height: 800 });
	await expect(page.locator('.ad-box ins.adsbygoogle')).toBeVisible();
	expect(await page.evaluate(() => /** @type {any} */ (window).__shows)).toHaveLength(1);
});

test('a results box never reaches past the column it sits in', async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 568 });
	await stubLoader(page);
	await open(page);
	await page.getByRole('button', { name: /Play.*Level 1/ }).click();
	await waitForBoard(page);
	await solveBoard(page);
	await expect(results(page)).toBeVisible();
	await page.waitForTimeout(300);
	for (const box of await page.locator('.ad-box').all()) {
		const r = /** @type {NonNullable<Awaited<ReturnType<typeof box.boundingBox>>>} */ (
			await box.boundingBox()
		);
		expect(r.x + r.width).toBeLessThanOrEqual(320 - 12);
	}
});

test('a token bought in another tab keeps an offline results screen free of boxes', async ({
	page
}) => {
	await page.setViewportSize({ width: 412, height: 800 });
	await stubLoader(page);
	await open(page);
	await page.getByRole('button', { name: /Play.*Level 1/ }).click();
	await waitForBoard(page);
	await page.evaluate(() => localStorage.setItem('ihtfy-ad-free', 'x.y.z'));
	await page.context().setOffline(true);
	await solveBoard(page);
	await expect(results(page)).toBeVisible();
	await page.waitForTimeout(300);
	await expect(page.locator('aside, .ad-box')).toHaveCount(0);
});

/** A purchase check that counts its runs and accepts only the token `good.y.z`, stored or in a cookie. */
const CHECKS = `async () => {
	window.__checks = (window.__checks ?? 0) + 1;
	return localStorage.getItem('ihtfy-ad-free') === 'good.y.z' ||
		document.cookie.includes('ihtfy-ad-free=good.y.z');
}`;

/** A purchase arriving from another tab: the site-wide cookie, beside whatever is stored here. */
const buyElsewhere = (/** @type {import('@playwright/test').Page} */ page) =>
	page.evaluate(() => {
		document.cookie = 'ihtfy-ad-free=good.y.z';
	});

/** The tab coming back into view, as far as the page can tell. */
const returnToTab = (/** @type {import('@playwright/test').Page} */ page) =>
	page.evaluate(() => {
		document.dispatchEvent(new Event('visibilitychange'));
	});

const comeOnline = (/** @type {import('@playwright/test').Page} */ page) =>
	page.evaluate(() => {
		dispatchEvent(new Event('online'));
	});

test('a purchase in another tab takes the box away when the tab returns, beside a rejected token', async ({
	page
}) => {
	await page.setViewportSize({ width: 412, height: 800 });
	await stubLoader(page, CHECKS);
	await holdToken(page);
	await open(page);
	// The stored token does not count, so the results screen has its ad.
	await finishLevel(page);
	await buyElsewhere(page);
	await returnToTab(page);
	await expect(page.locator('aside, .ad-box')).toHaveCount(0);
});

test('a purchase in another tab takes the box away from a screen opened with no token', async ({
	page
}) => {
	await page.setViewportSize({ width: 412, height: 800 });
	await stubLoader(page, CHECKS);
	await open(page);
	await finishLevel(page);
	await buyElsewhere(page);
	await returnToTab(page);
	await expect(page.locator('aside, .ad-box')).toHaveCount(0);
});

test('a purchase in a window beside this one takes the box away when this window gets focus', async ({
	page
}) => {
	await page.setViewportSize({ width: 412, height: 800 });
	await stubLoader(page, CHECKS);
	await open(page);
	await finishLevel(page);
	await buyElsewhere(page);
	await page.evaluate(() => {
		dispatchEvent(new Event('focus'));
	});
	await expect(page.locator('aside, .ad-box')).toHaveCount(0);
});

test('a purchase check that fails after the connection returned runs once more', async ({
	page
}) => {
	await page.setViewportSize({ width: 412, height: 800 });
	/** @type {import('@playwright/test').Route[]} */
	const waiting = [];
	// The first request for the loader hangs until the test fails it; later ones are answered.
	await page.route('https://ihtfy.com/ads/v1.js', (route) =>
		waiting.push(route) > 1
			? route.fulfill({ contentType: 'text/javascript', body: loader() })
			: undefined
	);
	await holdToken(page);
	// The page's load event waits for the hanging loader, so the test goes on without it.
	const loaded = open(page);
	await page.getByRole('button', { name: /Play.*Level 1/ }).click();
	await waitForBoard(page);
	await solveBoard(page);
	await expect(results(page)).toBeVisible();
	await expect.poll(() => waiting.length).toBe(1);
	await comeOnline(page);
	await waiting[0].abort();
	await loaded;
	await expect(page.locator('.ad-box ins.adsbygoogle')).toHaveCount(1);
});

test('a check for new tokens that joined a failing load runs once more', async ({ page }) => {
	await page.setViewportSize({ width: 412, height: 800 });
	/** @type {import('@playwright/test').Route[]} */
	const waiting = [];
	// The first request for the loader hangs until the test fails it; later ones are answered.
	await page.route('https://ihtfy.com/ads/v1.js', (route) =>
		waiting.push(route) > 1
			? route.fulfill({ contentType: 'text/javascript', body: loader() })
			: undefined
	);
	await holdToken(page);
	// The page's load event waits for the hanging loader, so the test goes on without it.
	const loaded = open(page);
	await page.getByRole('button', { name: /Play.*Level 1/ }).click();
	await waitForBoard(page);
	await solveBoard(page);
	await expect(results(page)).toBeVisible();
	await expect.poll(() => waiting.length).toBe(1);
	// Another rejected token arrives while the loader is still on its way.
	await page.evaluate(() => {
		document.cookie = 'ihtfy-ad-free=other.y.z';
	});
	await returnToTab(page);
	await waiting[0].abort();
	await loaded;
	await expect(page.locator('.ad-box ins.adsbygoogle')).toHaveCount(1);
});

test('a purchase check that could not finish runs again when the connection returns', async ({
	page
}) => {
	await page.setViewportSize({ width: 412, height: 800 });
	let down = true;
	await page.route('https://ihtfy.com/ads/v1.js', (route) =>
		down ? route.abort() : route.fulfill({ contentType: 'text/javascript', body: loader() })
	);
	await holdToken(page);
	await open(page);
	await page.getByRole('button', { name: /Play.*Level 1/ }).click();
	await waitForBoard(page);
	await solveBoard(page);
	await expect(results(page)).toBeVisible();
	// Nothing could check the token, so no box is reserved.
	await page.waitForTimeout(300);
	await expect(page.locator('aside, .ad-box')).toHaveCount(0);
	down = false;
	await comeOnline(page);
	await expect(page.locator('.ad-box ins.adsbygoogle')).toHaveCount(1);
});

test('a rejected token left in storage is not checked again and keeps its ad', async ({ page }) => {
	await page.setViewportSize({ width: 412, height: 800 });
	await stubLoader(page, CHECKS);
	await holdToken(page);
	await open(page);
	await finishLevel(page);
	await page.locator('.ad-box ins.adsbygoogle').evaluate((ins) => (ins.id = 'first-ad'));
	const checks = () => page.evaluate(() => /** @type {any} */ (window).__checks);
	const before = await checks();
	await returnToTab(page);
	await comeOnline(page);
	await page.waitForTimeout(300);
	await expect(page.locator('#first-ad')).toBeVisible();
	expect(await checks()).toBe(before);
	expect(await page.evaluate(() => /** @type {any} */ (window).__shows.length)).toBe(1);
});

test('a late answer for an older token does not replace the answer for a newer one', async ({
	page
}) => {
	await page.setViewportSize({ width: 412, height: 800 });
	// Each check waits in line until the test answers it.
	await stubLoader(page, `() => new Promise((resolve) => (window.__answers ??= []).push(resolve))`);
	await holdToken(page);
	await open(page);
	await page.getByRole('button', { name: /Play.*Level 1/ }).click();
	await waitForBoard(page);
	await solveBoard(page);
	await expect(results(page)).toBeVisible();
	const waiting = () => page.evaluate(() => /** @type {any} */ (window).__answers?.length ?? 0);
	await expect.poll(waiting).toBe(1);
	await buyElsewhere(page);
	await returnToTab(page);
	await expect.poll(waiting).toBe(2);
	// The check that saw the purchase ends first; the one for the old token alone ends after it.
	await page.evaluate(() => /** @type {any} */ (window).__answers[1](true));
	await page.evaluate(() => /** @type {any} */ (window).__answers[0](false));
	await page.waitForTimeout(300);
	await expect(page.locator('aside, .ad-box')).toHaveCount(0);
});

test('an ad that was still loading when the window widened is asked for again after it narrows', async ({
	page
}) => {
	await page.setViewportSize({ width: 1280, height: 800 });
	// A loader that places its ads only when told to, and drops a box that left the page.
	await page.route('https://ihtfy.com/ads/v1.js', (route) =>
		route.fulfill({
			contentType: 'text/javascript',
			body: `window.__waiting = [];
window.ihtfyAds = {
	show(box) { window.__waiting.push(box); },
	adFree: async () => false
};
window.__place = () => {
	for (const box of window.__waiting.splice(0)) {
		if (box.isConnected) box.append(Object.assign(document.createElement('ins'), { className: 'adsbygoogle' }));
	}
};`
		})
	);
	await open(page);
	await page.getByRole('button', { name: /Play.*Level 1/ }).click();
	await waitForBoard(page);
	await solveBoard(page);
	await expect(results(page)).toBeVisible();
	await expect(results(page).locator('.ad-box')).toHaveCount(1);
	await expect
		.poll(() => page.evaluate(() => /** @type {any} */ (window).__waiting?.length))
		.toBe(1);
	await page.setViewportSize({ width: 1600, height: 800 });
	await expect(results(page).locator('.ad-box')).toHaveCount(0);
	await page.evaluate(() => /** @type {any} */ (window).__place());
	await page.setViewportSize({ width: 1280, height: 800 });
	await expect(results(page).locator('.ad-box')).toHaveCount(1);
	await expect
		.poll(() => page.evaluate(() => /** @type {any} */ (window).__waiting.length))
		.toBe(1);
	await page.evaluate(() => /** @type {any} */ (window).__place());
	await expect(page.locator('.ad-box ins.adsbygoogle')).toHaveCount(1);
});

test('widening the results screen never shows two boxes', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 800 });
	await stubLoader(page);
	await open(page);
	await finishLevel(page);
	expect((await measure(page)).size).toBe('300x250');
	const visibleBoxes = () =>
		page.locator('.ad-box').evaluateAll((els) => els.filter((el) => el.getClientRects().length));
	await page.setViewportSize({ width: 1600, height: 800 });
	await expect(page.locator('.ad-box[data-ad-size="300x600"] ins.adsbygoogle')).toHaveCount(1);
	expect(await visibleBoxes()).toHaveLength(1);
	await expect(results(page).locator('.ad-box')).toHaveCount(0);
	await page.setViewportSize({ width: 1280, height: 800 });
	await expect(page.locator('.ad-box[data-ad-size="300x600"]')).toHaveCount(0);
	expect(await visibleBoxes()).toHaveLength(0);
});

/** Adds break support to the stand-in loader: `__break` holds the break being shown. */
const withBreaks = (/** @type {import('@playwright/test').Page} */ page) =>
	page.route('https://ihtfy.com/ads/v1.js', (route) =>
		route.fulfill({
			contentType: 'text/javascript',
			body: `${loader()}
Object.assign(window.ihtfyAds, {
	prepareBreaks() {},
	breakReady: () => !!window.__ready,
	adBreak(options) {
		window.__ready = false;
		window.__asked = (window.__asked ?? 0) + 1;
		return new Promise((resolve) => {
			window.__break = {
				start: options.beforeAd,
				end() { options.afterAd(); resolve(true); },
				none: () => resolve(false),
				// A real full-screen ad adds #google_vignette to the address as it shows, and
				// steps Back off it with history.back() when it closes. That Back can land
				// before or after the ad says it ended.
				vignette() { location.hash = 'google_vignette'; },
				async closeVignette(backFirst) {
					const landed = new Promise((done) => addEventListener('popstate', done, { once: true }));
					history.back();
					if (backFirst) await landed;
					options.afterAd();
					resolve(true);
					await landed;
				}
			};
		});
	}
});`
		})
	);
const breakDue = (/** @type {import('@playwright/test').Page} */ page) =>
	page.evaluate(() => {
		/** @type {any} */ (window).__ready = true;
	});
const breakCall = (
	/** @type {import('@playwright/test').Page} */ page,
	/** @type {'start' | 'end' | 'none'} */ step
) => page.evaluate((s) => /** @type {any} */ (window).__break[s](), step);

test('a full-screen ad may come between two levels, never on top of a results ad', async ({
	page
}) => {
	// Three levels drawn: WebKit on CI needs more than the default 30 s.
	test.slow();
	await withBreaks(page);
	await open(page);
	await finishLevel(page);
	// A break that comes due while this screen's own ad is up waits for a later level.
	await breakDue(page);
	await page.getByRole('button', { name: 'Next ›' }).click();
	await waitForBoard(page);
	expect(await page.evaluate(() => /** @type {any} */ (window).__asked)).toBeUndefined();

	await solveBoard(page);
	await expect(results(page)).toBeVisible();
	await expect(page.locator('.ad-box')).toHaveCount(0);
	const next = page.getByRole('button', { name: 'Next ›' });
	await next.click();
	await breakCall(page, 'start');
	await expect(next).not.toBeFocused();
	await expect(results(page)).toBeVisible();
	await breakCall(page, 'end');
	await waitForBoard(page);
	await expect(page.getByText('Level 3', { exact: true })).toBeVisible();
	expect(await page.evaluate(() => /** @type {any} */ (window).__asked)).toBe(1);
});

test('with the play ad beside the puzzle, no full-screen ad follows the results screen', async ({
	page
}) => {
	// Two levels drawn at 1600 px wide: WebKit on CI needs more than the default 30 s.
	test.slow();
	await page.setViewportSize({ width: 1600, height: 900 });
	await withBreaks(page);
	await open(page);
	await finishLevel(page);
	await expect(page.locator('.ad-box[data-ad-size="300x600"]')).toHaveCount(1);
	await page.getByRole('button', { name: 'Next ›' }).click();
	await waitForBoard(page);
	await breakDue(page);
	await solveBoard(page);
	await expect(results(page)).toBeVisible();
	await expect(page.locator('.ad-box[data-ad-size="300x600"] ins.adsbygoogle')).toHaveCount(1);
	await page.getByRole('button', { name: 'Next ›' }).click();
	await waitForBoard(page);
	await expect(page.getByText('Level 3', { exact: true })).toBeVisible();
	expect(await page.evaluate(() => /** @type {any} */ (window).__asked)).toBeUndefined();
});

test('widening the results screen until the play ad shows beside it drops the full-screen ad, even narrowed again', async ({
	page
}) => {
	// Two levels drawn at 1600 px wide: WebKit on CI needs more than the default 30 s.
	test.slow();
	await page.setViewportSize({ width: 1280, height: 800 });
	await withBreaks(page);
	await open(page);
	await finishLevel(page);
	await page.getByRole('button', { name: 'Next ›' }).click();
	await waitForBoard(page);
	await breakDue(page);
	await solveBoard(page);
	await expect(results(page)).toBeVisible();
	await expect(page.locator('.ad-box')).toHaveCount(0);
	await page.setViewportSize({ width: 1600, height: 900 });
	await expect(page.locator('.ad-box[data-ad-size="300x600"] ins.adsbygoogle')).toHaveCount(1);
	await page.setViewportSize({ width: 1280, height: 800 });
	await expect(page.locator('.ad-box')).toHaveCount(0);
	await page.getByRole('button', { name: 'Next ›' }).click();
	await waitForBoard(page);
	await expect(page.getByText('Level 3', { exact: true })).toBeVisible();
	expect(await page.evaluate(() => /** @type {any} */ (window).__asked)).toBeUndefined();
});

test('a full-screen ad still on its way is refused once the play ad shows beside the results', async ({
	page
}) => {
	// Two levels, the second ending at 1600 px wide: WebKit on CI needs more than the default 30 s.
	test.slow();
	await page.setViewportSize({ width: 1280, height: 800 });
	await withBreaks(page);
	await open(page);
	await finishLevel(page);
	await page.getByRole('button', { name: 'Next ›' }).click();
	await waitForBoard(page);
	await breakDue(page);
	await solveBoard(page);
	await page.getByRole('button', { name: 'Next ›' }).click();
	await page.waitForFunction(() => Boolean(/** @type {any} */ (window).__break));
	await page.setViewportSize({ width: 1600, height: 900 });
	await expect(page.locator('.ad-box[data-ad-size="300x600"] ins.adsbygoogle')).toHaveCount(1);
	expect(await breakCall(page, 'start')).toBe(false);
	// The loader answers a refused ad as one that did not show.
	await breakCall(page, 'none');
	await waitForBoard(page);
	await expect(page.getByText('Level 3', { exact: true })).toBeVisible();
});

test('leaving the results under a full-screen ad starts no level when it ends', async ({
	page
}) => {
	await withBreaks(page);
	await open(page);
	await finishLevel(page);
	await page.getByRole('button', { name: 'Next ›' }).click();
	await waitForBoard(page);
	await breakDue(page);
	await solveBoard(page);
	await page.getByRole('button', { name: 'Next ›' }).click();
	await breakCall(page, 'start');
	await page.goBack();
	const play = page.getByRole('button', { name: /Play.*Level 3/ });
	await expect(play).toBeVisible();
	await breakCall(page, 'end');
	await page.waitForTimeout(500);
	await expect(play).toBeVisible();
});

test('pressing Back out of results after beforeAd lets Home taps work immediately and resumes audio', async ({
	page
}) => {
	await page.addInitScript(() => {
		const AC = window.AudioContext;
		if (!AC) return;
		/** @type {any} */ (window).__audioLog = [];
		const origSuspend = AC.prototype.suspend;
		const origResume = AC.prototype.resume;
		AC.prototype.suspend = function () {
			/** @type {any} */ (window).__audioLog.push('suspend');
			return origSuspend.call(this);
		};
		AC.prototype.resume = function () {
			/** @type {any} */ (window).__audioLog.push('resume');
			return origResume.call(this);
		};
	});
	await withBreaks(page);
	await open(page);
	await finishLevel(page);
	await page.getByRole('button', { name: 'Next ›' }).click();
	await waitForBoard(page);
	await breakDue(page);
	await solveBoard(page);
	await page.getByRole('button', { name: 'Next ›' }).click();
	await page.evaluate(() => {
		/** @type {any} */ (window).__audioLog.length = 0;
		// The game's clock stands still from the ad's start until the tap below, so the tap lands
		// inside the 2 s wait for the ad to cover the game however slow the browser is.
		const now = performance.now();
		/** @type {any} */ (window).__realNow = performance.now.bind(performance);
		performance.now = () => now;
	});
	await breakCall(page, 'start');
	await expect
		.poll(() => page.evaluate(() => /** @type {any} */ (window).__audioLog))
		.toEqual(['suspend']);
	await page.goBack();
	const levels = page.getByRole('button', { name: /Levels/ });
	await expect(levels).toBeVisible();
	// A tap inside the 2 s wait must still open Levels and resume audio.
	await levels.click();
	await page.evaluate(() => (performance.now = /** @type {any} */ (window).__realNow));
	await expect(page.getByRole('heading', { name: 'Levels' })).toBeVisible();
	await expect
		.poll(() => page.evaluate(() => /** @type {any} */ (window).__audioLog))
		.toEqual(['suspend', 'resume']);
	// Late afterAd must remain a safe no-op.
	await breakCall(page, 'end');
	await page.waitForTimeout(300);
	await expect(page.getByRole('heading', { name: 'Levels' })).toBeVisible();
	expect(await page.evaluate(() => /** @type {any} */ (window).__audioLog)).toEqual([
		'suspend',
		'resume'
	]);
});

for (const backFirst of [false, true])
	test(`closing a full-screen ad that marked the address goes on to the next level (${backFirst ? 'Back lands first' : 'Back lands last'})`, async ({
		page
	}) => {
		await withBreaks(page);
		await open(page);
		await finishLevel(page);
		await page.getByRole('button', { name: 'Next ›' }).click();
		await waitForBoard(page);
		await breakDue(page);
		await solveBoard(page);
		await page.getByRole('button', { name: 'Next ›' }).click();
		await breakCall(page, 'start');
		await page.evaluate(() => /** @type {any} */ (window).__break.vignette());
		await expect(page).toHaveURL(/#google_vignette$/);
		await expect(results(page)).toBeVisible();
		await page.evaluate((b) => /** @type {any} */ (window).__break.closeVignette(b), backFirst);
		await waitForBoard(page);
		await expect(page.getByText('Level 3', { exact: true })).toBeVisible();
		await expect(page).not.toHaveURL(/#/);
		// Back still steps out of the level as before.
		await page.waitForTimeout(300);
		await expect(page.getByText('Level 3', { exact: true })).toBeVisible();
		await page.goBack();
		await expect(page.getByRole('button', { name: /Play.*Level 3/ })).toBeVisible();
	});

/** The index of the history entry the game is on, from the Navigation API every test engine has. */
const homeEntry = (/** @type {import('@playwright/test').Page} */ page) =>
	page.evaluate(() => /** @type {any} */ (window).navigation.currentEntry.index);

/** Waits for the game to settle on the history entry `index`, off any extra Back entry. */
const settledAt = (
	/** @type {import('@playwright/test').Page} */ page,
	/** @type {number} */ index
) =>
	page.waitForFunction(
		(index) =>
			/** @type {any} */ (window).navigation.currentEntry.index === index && !history.state?.guard,
		index
	);

test("Forward onto a closed full-screen ad's entry leaves Back working", async ({ page }) => {
	// Two levels and a full-screen ad: WebKit on a busy machine nears the default 30 s.
	test.slow();
	await withBreaks(page);
	await open(page);
	const home = await homeEntry(page);
	await finishLevel(page);
	await page.getByRole('button', { name: 'Next ›' }).click();
	await waitForBoard(page);
	await breakDue(page);
	await solveBoard(page);
	await page.getByRole('button', { name: 'Next ›' }).click();
	await breakCall(page, 'start');
	await page.evaluate(() => /** @type {any} */ (window).__break.vignette());
	await expect(page).toHaveURL(/#google_vignette$/);
	await page.evaluate(() => /** @type {any} */ (window).__break.closeVignette(false));
	await waitForBoard(page);
	await expect(page).not.toHaveURL(/#/);
	await page.goBack();
	await expect(page.getByRole('button', { name: /Play.*Level 3/ })).toBeVisible();
	// The ad's own entry is still ahead; Forward may reach it after the ad is long gone.
	await page.goForward();
	await expect(page).not.toHaveURL(/#/);
	await expect(page.getByRole('button', { name: /Play.*Level 3/ })).toBeVisible();
	// Forward lands two entries up; the game steps back off both to home's own entry.
	await settledAt(page, home);
	await page.getByRole('button', { name: /Levels/ }).click();
	await expect(page.getByRole('heading', { name: 'Levels' })).toBeVisible();
	await page.goBack();
	await expect(page.getByRole('button', { name: /Play.*Level 3/ })).toBeVisible();
});

test("Forward during play onto a closed full-screen ad's entry keeps the puzzle open", async ({
	page
}) => {
	// Two levels and a full-screen ad: WebKit on a busy machine nears the default 30 s.
	test.slow();
	await withBreaks(page);
	await open(page);
	const home = await homeEntry(page);
	await finishLevel(page);
	await page.getByRole('button', { name: 'Next ›' }).click();
	await waitForBoard(page);
	await breakDue(page);
	await solveBoard(page);
	await page.getByRole('button', { name: 'Next ›' }).click();
	await breakCall(page, 'start');
	await page.evaluate(() => /** @type {any} */ (window).__break.vignette());
	await page.evaluate(() => /** @type {any} */ (window).__break.closeVignette(false));
	await waitForBoard(page);
	// The ad's entry sits above the puzzle's extra one. The first Forward drops its mark, the
	// second finds it plain; each is undone and the puzzle stays.
	for (let i = 0; i < 2; i++) {
		await page.goForward();
		await page.waitForFunction(
			(index) =>
				/** @type {any} */ (window).navigation.currentEntry.index === index && history.state?.guard,
			home + 1
		);
		await expect(page).not.toHaveURL(/#/);
		await expect(page.locator('[data-tube]').first()).toBeVisible();
		await expect(page.getByRole('button', { name: /Play.*Level/ })).toHaveCount(0);
	}
	await page.goBack();
	await expect(page.getByRole('button', { name: /Play.*Level 3/ })).toBeVisible();
});

/**
 * Reloads with a full-screen ad's mark as a new entry on top. Pushing it, unlike setting
 * `location.hash`, fires no popstate, so the running app leaves it for startup to drop.
 */
async function reloadUnderAdMark(/** @type {import('@playwright/test').Page} */ page) {
	await page.evaluate(() => history.pushState(null, '', '#google_vignette'));
	await expect(page).toHaveURL(/#google_vignette$/);
	await page.reload();
}

test('a reload that brings back a full-screen ad mark leaves Back working', async ({ page }) => {
	await open(page, { unlocked: 4 });
	await reloadUnderAdMark(page);
	await expect(page).not.toHaveURL(/#/);
	await page.getByRole('button', { name: /Levels/ }).click();
	await page.getByRole('button', { name: /^Level 3,/ }).click();
	await waitForBoard(page);
	await page.goBack();
	await expect(page.getByRole('heading', { name: 'Levels' })).toBeVisible();
	await page.goBack();
	await expect(page.getByRole('button', { name: /Play.*Level 4/ })).toBeVisible();
});

test('a reload under a full-screen ad mark leaves home one Back press from leaving', async ({
	page
}) => {
	// A page before the game, for Back to leave to.
	await page.goto('/icons/icon-192.png');
	await open(page, { unlocked: 4 });
	const url = page.url();
	const home = await homeEntry(page);
	await page.getByRole('button', { name: /Levels/ }).click();
	await page.waitForFunction(() => Boolean(history.state?.guard));
	// A full-screen ad marks the address over the app's own Back entry, then the tab reloads.
	await reloadUnderAdMark(page);
	await expect(page.getByRole('button', { name: /Play.*Level 4/ })).toBeVisible();
	await expect(page).toHaveURL(url);
	await settledAt(page, home);
	await page.goBack();
	await expect(page).toHaveURL(/icon-192\.png$/);
});

test('after a reload under a full-screen ad mark, Forward brings no mark back', async ({
	page
}) => {
	await open(page, { unlocked: 4 });
	const home = await homeEntry(page);
	await page.getByRole('button', { name: /Levels/ }).click();
	await page.waitForFunction(() => Boolean(history.state?.guard));
	await reloadUnderAdMark(page);
	await expect(page.getByRole('button', { name: /Play.*Level 4/ })).toBeVisible();
	await settledAt(page, home);
	// Forward steps over the Levels screen's Back entry onto the entry the mark was dropped from.
	await page.goForward();
	await settledAt(page, home + 2);
	await expect(page).not.toHaveURL(/#/);
	await page.getByRole('button', { name: /Levels/ }).click();
	await expect(page.getByRole('heading', { name: 'Levels' })).toBeVisible();
	await page.goBack();
	await expect(page.getByRole('button', { name: /Play.*Level 4/ })).toBeVisible();
});

test('opening the game with a full-screen ad mark and no game entry below drops the mark', async ({
	page
}) => {
	await open(page, { unlocked: 4 });
	await page.goto('/icons/icon-192.png');
	await page.goto('/#google_vignette');
	await expect(page.getByRole('button', { name: /Play.*Level 4/ })).toBeVisible();
	await expect(page).not.toHaveURL(/#/);
	await page.goBack();
	await expect(page).toHaveURL(/icon-192\.png$/);
});
