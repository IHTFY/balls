import { expect, test } from '@playwright/test';
import { open, waitForBoard } from './helpers.js';

test.use({ serviceWorkers: 'block' });

const sizes = [
	{ width: 320, height: 568 },
	{ width: 320, height: 800 },
	{ width: 360, height: 640 },
	{ width: 360, height: 800 },
	{ width: 412, height: 800 },
	{ width: 568, height: 320 },
	{ width: 844, height: 390 }
];

for (const size of sizes) {
	test(`the daily gift button covers nothing on Home at ${size.width}x${size.height}`, async ({
		page
	}) => {
		await page.setViewportSize(size);
		await open(page, { gift: { last: '2020-01-01', streak: 3 } });
		const gift = page.getByRole('button', { name: 'Open your daily gift' });
		await expect(gift).toBeVisible();
		// Let the entrance finish and the wiggle sit at rest between wobbles.
		await page.waitForTimeout(1000);
		const hits = await page.evaluate(() => {
			const rect = (/** @type {Element} */ el) => el.getBoundingClientRect();
			const g = rect(/** @type {Element} */ (document.querySelector('.gift')));
			const others = [
				...document.querySelectorAll(
					'.home button:not(.gift), .home a, .home .word, .home .streak, .home small'
				)
			];
			return others
				.filter((el) => {
					const r = rect(el);
					return r.left < g.right && g.left < r.right && r.top < g.bottom && g.top < r.bottom;
				})
				.map((el) => el.textContent?.trim().slice(0, 20) || el.className);
		});
		expect(hits).toEqual([]);
	});
}

for (const source of ['the system setting', 'the game setting']) {
	test(`the daily gift button takes taps with motion reduced by ${source}`, async ({ page }) => {
		const inGame = source === 'the game setting';
		await page.emulateMedia({ reducedMotion: inGame ? 'no-preference' : 'reduce' });
		await open(page, {
			gift: { last: '2020-01-01', streak: 3 },
			settings: { music: false, reducedMotion: inGame }
		});
		const gift = page.getByRole('button', { name: 'Open your daily gift' });
		await expect(page.locator('.app.reduced')).toBeVisible();
		await expect(gift).toBeVisible();
		await page.waitForTimeout(1000);
		// The icon alone can sit above a covering element, so try the button around it too.
		const covered = await gift.evaluate((button) => {
			const { x, y, width, height } = button.getBoundingClientRect();
			return [
				[0.5, 0.5],
				[0.5, 0.1],
				[0.5, 0.9],
				[0.1, 0.5],
				[0.9, 0.5]
			].filter(([fx, fy]) => {
				const hit = document.elementFromPoint(x + width * fx, y + height * fy);
				return !button.contains(hit);
			});
		});
		expect(covered).toEqual([]);
	});
}

test('the Play toolbar buttons keep their names when the labels are hidden in landscape', async ({
	page
}) => {
	await page.setViewportSize({ width: 568, height: 320 });
	await open(page, { unlocked: 6 });
	await page.getByRole('button', { name: /Level 6/ }).click();
	await waitForBoard(page);
	const toolbar = page.locator('nav.toolbar');
	await expect(toolbar.locator('.tool span:not(.bubble)').first()).toBeHidden();
	for (const name of ['Undo', 'Restart', 'Settings'])
		await expect(toolbar.getByRole('button', { name })).toBeVisible();
});
