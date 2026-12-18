import { expect, test } from '@playwright/test';
import { open, waitForBoard } from './helpers.js';

test.use({ serviceWorkers: 'block' });

const sizes = [
	{ width: 360, height: 640 },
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
