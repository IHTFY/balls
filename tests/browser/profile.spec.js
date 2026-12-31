import { expect, test } from '@playwright/test';
import { solve } from '../../src/lib/game/solver.js';
import { open, readBoard, results, solveBoard, tap, waitForBoard } from './helpers.js';

/** @param {import('@playwright/test').Page} page */
const stored = (page) =>
	page.evaluate(() => JSON.parse(localStorage.getItem('balls.profile.v1') ?? '{}'));

/**
 * Solves level 1 in `page` and waits for the result to be saved.
 * @param {import('@playwright/test').Page} page
 */
async function clearLevel1(page) {
	await page.getByRole('button', { name: /Play.*Level 1/ }).click();
	await waitForBoard(page);
	await solveBoard(page);
	await expect(results(page)).toContainText('Level 1');
	await expect.poll(async () => (await stored(page)).stars?.['1']).toBe(3);
}

/**
 * Sends the events a browser sends when a tab is switched away from and then closed.
 * @param {import('@playwright/test').Page} page
 */
async function hideAndClose(page) {
	await page.evaluate(() => {
		Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
		document.dispatchEvent(new Event('visibilitychange'));
		window.dispatchEvent(new Event('pagehide'));
	});
	await page.close();
}

test('a second copy left open does not undo progress made in the first', async ({ context }) => {
	const idle = await context.newPage();
	await open(idle);
	await expect(idle.getByRole('button', { name: /Play.*Level 1/ })).toBeVisible();

	const playing = await context.newPage();
	await open(playing);
	await clearLevel1(playing);
	const { coins } = await stored(playing);
	expect(coins).toBeGreaterThan(100);
	await playing.close();

	await hideAndClose(idle);

	const later = await context.newPage();
	await later.goto('/');
	await expect(later.getByRole('button', { name: /Play.*Level 2/ })).toBeVisible();
	const saved = await stored(later);
	expect(saved.stars['1']).toBe(3);
	expect(saved.coins).toBe(coins);
});

test('a change in a second copy keeps progress made in the first', async ({ context }) => {
	const idle = await context.newPage();
	await open(idle);
	await expect(idle.getByRole('button', { name: /Play.*Level 1/ })).toBeVisible();

	const playing = await context.newPage();
	await open(playing);
	await clearLevel1(playing);
	await playing.close();

	// The other copy picks up the new level without a reload, then changes a setting.
	await expect(idle.getByRole('button', { name: /Play.*Level 2/ })).toBeVisible();
	await idle.getByRole('button', { name: 'Settings' }).click();
	await idle.getByRole('switch', { name: 'Sound effects' }).click();
	await expect.poll(async () => (await stored(idle)).settings.sound).toBe(false);
	await hideAndClose(idle);

	const later = await context.newPage();
	await later.goto('/');
	const saved = await stored(later);
	expect(saved.stars['1']).toBe(3);
	expect(saved.unlocked).toBe(2);
});

test('a win in one copy and a setting changed in another are both kept', async ({ context }) => {
	const playing = await context.newPage();
	await open(playing);
	await playing.getByRole('button', { name: /Play.*Level 1/ }).click();
	await waitForBoard(playing);

	const other = await context.newPage();
	await open(other);
	await other.getByRole('button', { name: 'Settings' }).click();

	// Two real pages cannot fix which save lands first; tests/storage.test.js covers each order.
	await solveBoard(playing);
	await other.getByRole('switch', { name: 'Vibration' }).click();
	await expect.poll(async () => (await stored(other)).settings.haptics).toBe(false);
	await expect.poll(async () => (await stored(playing)).stars?.['1']).toBe(3);
	const saved = await stored(playing);
	expect(saved.unlocked).toBe(2);
	expect(saved.settings.haptics).toBe(false);
	await expect.poll(async () => (await stored(other)).stars?.['1']).toBe(3);
});

test('resetting progress in one copy restarts another that still shows a board', async ({
	context
}) => {
	const seed = { unlocked: 2, stars: { 1: 3 }, coins: 300 };
	const playing = await context.newPage();
	await open(playing, seed);
	await playing.getByRole('button', { name: /Play.*Level 2/ }).click();
	await waitForBoard(playing);
	await tap(playing, 0);

	const other = await context.newPage();
	await open(other, seed);
	await other.getByRole('button', { name: 'Settings' }).click();
	for (const label of ['Reset progress', 'Erase everything?', 'Really? Tap once more'])
		await other.getByRole('button', { name: label }).click();
	await expect(other.getByRole('button', { name: /Play.*Level 1/ })).toBeVisible();

	// The copy with the old board starts over too, and the old board is not saved again.
	await expect(playing.getByRole('button', { name: /Play.*Level 1/ })).toBeVisible();
	await hideAndClose(other);
	const saved = await stored(playing);
	expect(saved.unlocked).toBe(1);
	expect(saved.stars).toEqual({});
	expect(saved.coins).toBe(100);
	expect(saved.saved).toBeNull();

	// A board started after the reset saves as usual.
	await playing.getByRole('button', { name: /Play.*Level 1/ }).click();
	await waitForBoard(playing);
	await tap(playing, 0);
	await expect.poll(async () => (await stored(playing)).saved?.level).toBe(1);
});

test('a copy left behind on a level takes up the moves made in another', async ({ context }) => {
	await context.addInitScript(() => {
		let hidden = false;
		Object.defineProperty(document, 'visibilityState', {
			configurable: true,
			get: () => (hidden ? 'hidden' : 'visible')
		});
		Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
		Object.assign(window, {
			setHidden: (/** @type {boolean} */ value) => {
				hidden = value;
				document.dispatchEvent(new Event('visibilitychange'));
			}
		});
	});
	/**
	 * @param {import('@playwright/test').Page} page
	 * @param {boolean} hidden
	 */
	const setHidden = (page, hidden) =>
		page.evaluate((value) => /** @type {any} */ (window).setHidden(value), hidden);
	const level6 = /Level 6 ·/;

	const behind = await context.newPage();
	await open(behind, { unlocked: 6, stars: { 1: 3, 2: 3, 3: 3, 4: 3, 5: 3 } });
	await behind.getByRole('button', { name: level6 }).click();
	await waitForBoard(behind);
	await expect.poll(async () => (await stored(behind)).saved?.level).toBe(6);
	await setHidden(behind, true);

	const playing = await context.newPage();
	await playing.goto('/');
	await playing.getByRole('button', { name: level6 }).click();
	await waitForBoard(playing);
	const { tubes, capacity } = await readBoard(playing);
	for (const [from, to] of (solve(tubes, capacity).moves ?? []).slice(0, 2)) {
		await tap(playing, from);
		await tap(playing, to);
	}
	await expect.poll(async () => (await stored(playing)).saved?.game.history.length).toBe(2);
	const board = await readBoard(playing);

	// The player switches back to the first copy and stays past a tick of its clock.
	await setHidden(playing, true);
	await setHidden(behind, false);
	await behind.waitForTimeout(1500);
	expect.soft(await readBoard(behind), 'the copy shows the newer board').toEqual(board);
	await hideAndClose(behind);
	await hideAndClose(playing);

	const later = await context.newPage();
	await later.goto('/');
	expect((await stored(later)).saved?.game.history).toHaveLength(2);
	await later.getByRole('button', { name: level6 }).click();
	await waitForBoard(later);
	expect(await readBoard(later)).toEqual(board);
});

/** A player who has cleared a level and has not opened today's gift, so the prompt shows. */
const giftWaiting = {
	coins: 0,
	gift: { last: '2020-01-01', streak: 3 },
	stats: { solved: 1 },
	achievements: { first: '2026-01-01' }
};

test('a gift prompt closed without opening stays closed when another copy saves', async ({
	context
}) => {
	const page = await context.newPage();
	await open(page, giftWaiting);
	const prompt = page.getByRole('dialog', { name: 'Daily gift' });
	await expect(prompt).toBeVisible();
	await prompt.getByRole('button', { name: 'Close' }).click();
	await expect(prompt).toHaveCount(0);

	const other = await context.newPage();
	await other.goto('/');
	await other.evaluate(() => {
		const saved = JSON.parse(localStorage.getItem('balls.profile.v1') ?? '{}');
		saved.settings.sound = false;
		localStorage.setItem('balls.profile.v1', JSON.stringify(saved));
	});

	// Longer than the prompt waits to show.
	await page.waitForTimeout(1500);
	await expect(prompt).toHaveCount(0);
	// The save did reach this copy, and the gift is still there to open by hand.
	await page.getByRole('button', { name: 'Settings' }).click();
	await expect(page.getByRole('switch', { name: 'Sound effects' })).not.toBeChecked();
	await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
	await page.getByRole('button', { name: 'Open your daily gift' }).click();
	await prompt.getByRole('button', { name: 'Open gift' }).click();
	await expect(prompt.getByRole('button', { name: 'Collect' })).toBeVisible();
});

test('a gift opened in one copy closes the gift prompt in another', async ({ context }) => {
	const first = await context.newPage();
	await open(first, giftWaiting);
	const second = await context.newPage();
	await open(second, giftWaiting);
	const prompt = second.getByRole('dialog', { name: 'Daily gift' });
	await expect(prompt).toBeVisible();

	await first.getByRole('button', { name: 'Open gift' }).click();
	await expect(first.getByRole('button', { name: 'Collect' })).toBeVisible();

	// The other copy has no gift left to open today.
	await expect(prompt).toHaveCount(0);
	await expect(second.getByRole('button', { name: 'Open your daily gift' })).toHaveCount(0);
	await expect(first.getByRole('button', { name: 'Collect' })).toBeVisible();
	expect((await stored(second)).coins).toBe(30);
});

test('the home screen left open past midnight offers the new daily and gift', async ({ page }) => {
	await page.clock.install({ time: new Date('2026-10-22T23:58:00') });
	await open(page, {
		stats: { solved: 1 },
		achievements: { first: '2026-10-01' },
		daily: { done: { '2026-10-22': { moves: 20, stars: 3, seconds: 60 } }, streak: 1 }
	});
	const daily = page.getByRole('button', { name: /Daily/ });
	await expect(daily).toContainText('Done');
	await expect(page.getByRole('button', { name: 'Open your daily gift' })).toHaveCount(0);

	await page.clock.runFor(3 * 60_000);
	await expect(daily).toContainText('New puzzle today!');
	await expect(page.getByRole('button', { name: 'Open your daily gift' })).toBeVisible();
});

test('the home screen catches up on the date when the page comes back', async ({ page }) => {
	await page.clock.install({ time: new Date('2026-10-22T23:59:50') });
	await open(page, {
		daily: { done: { '2026-10-22': { moves: 20, stars: 3, seconds: 60 } }, streak: 1 }
	});
	const daily = page.getByRole('button', { name: /Daily/ });
	await expect(daily).toContainText('Done');
	// Past midnight, before the screen's own timer next runs.
	await page.clock.setSystemTime(new Date('2026-10-23T00:00:05'));
	await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
	await expect(daily).toContainText('New puzzle today!');
});

/**
 * Makes one move on the board that is open.
 * @param {import('@playwright/test').Page} page
 */
async function moveOnce(page) {
	await waitForBoard(page);
	const { tubes, capacity } = await readBoard(page);
	const [from, to] = (solve(tubes, capacity).moves ?? [])[0];
	await tap(page, from);
	await tap(page, to);
	return readBoard(page);
}

/**
 * Leaves level 6 and the Daily one move in, then reloads the home screen.
 * @param {import('@playwright/test').Page} page
 */
async function leaveBothUnfinished(page) {
	// A Thursday: Friday's Daily hides balls, so its solution can't be read off the board.
	await page.clock.install({ time: new Date('2026-10-22T12:00:00') });
	await open(page, { unlocked: 6, stars: { 1: 3, 2: 3, 3: 3, 4: 3, 5: 3 } });
	const daily = page.getByRole('button', { name: /Daily/ });
	const home = page.getByRole('button', { name: 'Home' });
	await page.getByRole('button', { name: /Play.*Level 6/ }).click();
	const level = await moveOnce(page);
	await home.click();
	await expect(daily).toContainText('New puzzle today!');
	await daily.click();
	const challenge = await moveOnce(page);
	await home.click();
	await expect(daily).toContainText('Continue');
	await expect(page.getByRole('button', { name: /Continue.*Level 6/ })).toBeVisible();
	await page.waitForTimeout(700);
	await page.reload();
	return { level, challenge };
}

test('the Daily stays unfinished beside an unfinished level', async ({ page }) => {
	const { challenge } = await leaveBothUnfinished(page);
	await page.getByRole('button', { name: /Daily/ }).click();
	await waitForBoard(page);
	expect(await readBoard(page)).toEqual(challenge);
});

test('another level asks before replacing one left beside the Daily, and Continue restores it', async ({
	page
}) => {
	const { level } = await leaveBothUnfinished(page);
	await page.getByRole('button', { name: /Levels/ }).click();
	await page.getByRole('button', { name: /^Level 3,/ }).click();
	const ask = page.getByRole('dialog', { name: 'Level 6 isn’t finished' });
	await expect(ask).toBeVisible();
	await ask.getByRole('button', { name: 'Continue Level 6' }).click();
	await waitForBoard(page);
	expect(await readBoard(page)).toEqual(level);
});

test('another level can replace an unfinished one', async ({ page }) => {
	await open(page, { unlocked: 6, stars: { 1: 3, 2: 3, 3: 3, 4: 3, 5: 3 } });
	await page.getByRole('button', { name: /Play.*Level 6/ }).click();
	await moveOnce(page);
	await page.getByRole('button', { name: 'Home' }).click();
	await page.getByRole('button', { name: /Levels/ }).click();
	await page.getByRole('button', { name: /^Level 3,/ }).click();
	const ask = page.getByRole('dialog', { name: 'Level 6 isn’t finished' });
	await ask.getByRole('button', { name: 'Start Level 3' }).click();
	await waitForBoard(page);
	await expect(page.getByRole('heading', { name: 'Level 3' })).toBeVisible();
	await expect.poll(async () => (await stored(page)).saved?.level).toBe(3);
});

for (const { button, level } of [
	{ button: 'Replay', level: 1 },
	{ button: 'Next ›', level: 2 }
])
	test(`${button} asks before replacing a level played on in another copy`, async ({ context }) => {
		const page = await context.newPage();
		await open(page, { unlocked: 6, stars: { 1: 3, 2: 3, 3: 3, 4: 3, 5: 3 } });
		await page.getByRole('button', { name: /Levels/ }).click();
		await page.getByRole('button', { name: /^Level 1,/ }).click();
		await waitForBoard(page);
		await solveBoard(page);
		await expect(results(page)).toBeVisible();
		await expect.poll(async () => (await stored(page)).stats?.solved).toBe(1);

		const other = await context.newPage();
		await other.goto('/');
		await other.getByRole('button', { name: /Play.*Level 6/ }).click();
		await waitForBoard(other);
		const { tubes, capacity } = await readBoard(other);
		const [from, to] = (solve(tubes, capacity).moves ?? [])[0];
		await tap(other, from);
		await tap(other, to);
		await expect.poll(async () => (await stored(other)).saved?.game?.moves).toBe(1);
		const board = await readBoard(other);
		await other.close();

		await results(page).getByRole('button', { name: button }).click();
		const ask = page.getByRole('dialog', { name: 'Level 6 isn’t finished' });
		await expect(ask.getByRole('button', { name: `Start Level ${level}` })).toBeVisible();
		await ask.getByRole('button', { name: 'Continue Level 6' }).click();
		await waitForBoard(page);
		expect(await readBoard(page)).toEqual(board);
	});

for (const answer of ['Continue Level 1', 'Start over'])
	test(`Replay asks about the same level played on in another copy: ${answer}`, async ({
		context
	}) => {
		const page = await context.newPage();
		await open(page);
		await page.getByRole('button', { name: /Play.*Level 1/ }).click();
		await waitForBoard(page);
		const dealt = await readBoard(page);
		await solveBoard(page);
		await expect(results(page)).toBeVisible();
		await expect.poll(async () => (await stored(page)).stats?.solved).toBe(1);

		const other = await context.newPage();
		await other.goto('/');
		await other.getByRole('button', { name: /Levels/ }).click();
		await other.getByRole('button', { name: /^Level 1,/ }).click();
		const played = await moveOnce(other);
		await expect.poll(async () => (await stored(other)).saved?.game?.moves).toBe(1);
		await other.close();

		await results(page).getByRole('button', { name: 'Replay' }).click();
		const ask = page.getByRole('dialog', { name: 'Level 1 isn’t finished' });
		await expect(ask).toBeVisible();
		expect((await stored(page)).saved.game.moves).toBe(1);
		await ask.getByRole('button', { name: answer }).click();
		await expect(ask).toBeHidden();
		await waitForBoard(page);
		await expect(page.getByRole('heading', { name: 'Level 1', exact: true })).toBeVisible();
		const kept = answer !== 'Start over';
		expect(await readBoard(page)).toEqual(kept ? played : dealt);
		await expect.poll(async () => (await stored(page)).saved.game.moves).toBe(kept ? 1 : 0);
	});

test('a level picked while the last question fades out gets its own question', async ({ page }) => {
	await open(page, { unlocked: 6, stars: { 1: 3, 2: 3, 3: 3, 4: 3, 5: 3 } });
	await page.getByRole('button', { name: /Play.*Level 6/ }).click();
	await moveOnce(page);
	await page.getByRole('button', { name: 'Home' }).click();
	await page.getByRole('button', { name: /Levels/ }).click();
	const level4 = await page.getByRole('button', { name: /^Level 4,/ }).elementHandle();
	await page.getByRole('button', { name: /^Level 3,/ }).click();
	await expect(page.getByRole('button', { name: 'Start Level 3' })).toBeVisible();
	// Both clicks run in the page, since the fade is shorter than a round trip can take.
	await page.evaluate(async (tile) => {
		/** @type {HTMLElement | null} */ (
			document.querySelector('[role="dialog"] [aria-label="Close"]')
		)?.click();
		await new Promise((done) => requestAnimationFrame(done));
		/** @type {HTMLElement} */ (tile).click();
	}, level4);
	await expect(page.getByRole('button', { name: 'Start Level 3' })).toHaveCount(0);
	await page.getByRole('button', { name: 'Start Level 4' }).click();
	await waitForBoard(page);
	await expect(page.getByRole('heading', { name: 'Level 4', exact: true })).toBeVisible();
});

test('the same level picked from the map while the Replay question fades out starts that level', async ({
	context
}) => {
	const page = await context.newPage();
	await open(page, { unlocked: 6, stars: { 1: 3, 2: 3, 3: 3, 4: 3, 5: 3 } });
	await page.getByRole('button', { name: /Levels/ }).click();
	await page.getByRole('button', { name: /^Level 1,/ }).click();
	await waitForBoard(page);
	await solveBoard(page);
	await expect(results(page)).toBeVisible();
	await expect.poll(async () => (await stored(page)).stats?.solved).toBe(1);

	const other = await context.newPage();
	await other.goto('/');
	await other.getByRole('button', { name: /Play.*Level 6/ }).click();
	await moveOnce(other);
	await expect.poll(async () => (await stored(other)).saved?.game?.moves).toBe(1);
	await other.close();

	await results(page).getByRole('button', { name: 'Replay' }).click();
	const ask = page.getByRole('dialog', { name: 'Level 6 isn’t finished' });
	await ask.getByRole('button', { name: 'Continue Level 6' }).waitFor();
	// The steps run in the page, since the fade is shorter than a round trip can take.
	await page.evaluate(async () => {
		const frame = () => new Promise((done) => requestAnimationFrame(done));
		/** @param {RegExp} label */
		const press = async (label) => {
			for (let tries = 0; tries < 30; tries++) {
				const button = [...document.querySelectorAll('button')].find((b) =>
					label.test(b.getAttribute('aria-label') ?? b.textContent.trim())
				);
				if (button) {
					button.click();
					return;
				}
				await frame();
			}
			throw new Error(`No button ${String(label)}`);
		};
		await press(/^Continue Level 6$/);
		await frame();
		history.back();
		await press(/^Level 1,/);
	});
	const start = ask.getByRole('button', { name: 'Start Level 1' });
	// The Replay question is gone once a single button is left.
	await expect(start).toHaveCount(1);
	await start.click();
	await waitForBoard(page);
	await expect(page.getByRole('heading', { name: 'Level 1', exact: true })).toBeVisible();
});

test('the question about an unfinished level follows what another copy does', async ({ page }) => {
	await open(page, { unlocked: 7, stars: { 1: 3, 2: 3, 3: 3, 4: 3, 5: 3, 6: 3 } });
	await page.getByRole('button', { name: /Play.*Level 7/ }).click();
	await waitForBoard(page);
	const { tubes, capacity } = await readBoard(page);
	const [from, to] = (solve(tubes, capacity).moves ?? [])[0];
	await tap(page, from);
	await tap(page, to);
	await page.getByRole('button', { name: 'Home' }).click();
	await expect.poll(async () => (await stored(page)).saved?.game?.moves).toBe(1);
	await page.getByRole('button', { name: /Levels/ }).click();
	await page.getByRole('button', { name: /^Level 3,/ }).click();
	await expect(page.getByRole('dialog', { name: 'Level 7 isn’t finished' })).toBeVisible();

	/** Another tab's save of the level, told to this one. @param {object} change */
	const saveElsewhere = async (change) => {
		const other = await page.context().newPage();
		await other.goto('/manifest.webmanifest');
		await other.evaluate((change) => {
			const key = 'balls.profile.v1';
			const profile = JSON.parse(localStorage.getItem(key) ?? '{}');
			const { revision, attempt } = profile.saved;
			profile.saved = { ...profile.saved, attempt, ...change, revision: revision + 1000 };
			localStorage.setItem(key, JSON.stringify(profile));
		}, change);
		await other.close();
	};
	// Space goes down while the question is about Level 7 and up once it is about Level 5.
	await page.getByRole('button', { name: 'Start Level 3' }).focus();
	await page.keyboard.down('Space');
	await page.evaluate(() => {
		const key = 'balls.profile.v1';
		const profile = JSON.parse(localStorage.getItem(key) ?? '{}');
		profile.saved = { ...profile.saved, level: 5, revision: profile.saved.revision + 1000 };
		const newValue = JSON.stringify(profile);
		localStorage.setItem(key, newValue);
		// Told here, since opening another tab would take the held key's focus away.
		window.dispatchEvent(new StorageEvent('storage', { key, newValue, storageArea: localStorage }));
	});
	const ask = page.getByRole('dialog', { name: 'Level 5 isn’t finished' });
	await expect(ask).toBeVisible();
	await page.keyboard.up('Space');
	// Starting a level leaves the map at once, while the question would still be fading out.
	await expect(page.getByRole('button', { name: /^Level 4,/ })).toBeVisible({ timeout: 1 });
	await expect(ask).toBeVisible();
	await expect(ask.getByRole('button', { name: 'Continue Level 5' })).toBeVisible();
	await saveElsewhere({ game: undefined });
	await expect(page.getByRole('dialog')).toHaveCount(0);
});
