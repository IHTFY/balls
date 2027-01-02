import { expect, test } from '@playwright/test';
import { open, results, solveBoard, waitForBoard } from './helpers.js';

const TEXT =
	/^Balls · Level 1\n(?:🔴🔵\n){3}⭐⭐⭐ \d+ moves \(par \d+\)\nhttps:\/\/balls\.ihtfy\.com$/u;

/**
 * Stands in for the share sheet and the clipboard, and records what each was given.
 * @param {import('@playwright/test').Page} page
 * @param {{ touch: boolean, sheet?: string, blocked?: boolean, clipboardOnlyBlocked?: boolean }} device `sheet` is the error the
 *   sheet ends with, or 'missing'; `blocked` refuses both clipboard APIs; `clipboardOnlyBlocked` refuses only `navigator.clipboard.writeText`
 */
const stub = (page, device) =>
	page.addInitScript(({ touch, sheet, blocked, clipboardOnlyBlocked }) => {
		const sent = {
			shared: /** @type {unknown[]} */ ([]),
			copied: /** @type {string[]} */ ([]),
			fallbackCopied: /** @type {string[]} */ ([])
		};
		Object.assign(window, { sent });
		const real = window.matchMedia.bind(window);
		window.matchMedia = (query) =>
			query === '(pointer: coarse)'
				? /** @type {MediaQueryList} */ ({ matches: touch })
				: real(query);
		Object.defineProperty(navigator, 'share', {
			configurable: true,
			value:
				sheet === 'missing'
					? undefined
					: (/** @type {unknown} */ data) => {
							sent.shared.push(data);
							return sheet ? Promise.reject(new DOMException('', sheet)) : Promise.resolve();
						}
		});
		Object.defineProperty(navigator, 'clipboard', {
			configurable: true,
			value: {
				writeText: (/** @type {string} */ text) => {
					if (blocked || clipboardOnlyBlocked)
						return Promise.reject(new DOMException('', 'NotAllowedError'));
					sent.copied.push(text);
					return Promise.resolve();
				}
			}
		});
		if (blocked) {
			Object.defineProperty(document, 'execCommand', {
				configurable: true,
				value: () => false
			});
		}
		if (clipboardOnlyBlocked) {
			document.addEventListener('copy', () => {
				const active = document.activeElement;
				const text =
					active instanceof HTMLTextAreaElement
						? active.value.slice(active.selectionStart, active.selectionEnd)
						: (window.getSelection()?.toString() ?? '');
				sent.fallbackCopied.push(text);
			});
		}
	}, device);

/** Solves level 1 and presses Share. @param {import('@playwright/test').Page} page */
async function shareLevel(page) {
	await open(page);
	await page.getByRole('button', { name: /Play.*Level 1/ }).click();
	await waitForBoard(page);
	await solveBoard(page);
	await results(page).getByRole('button', { name: 'Share' }).click();
}

/** @param {import('@playwright/test').Page} page */
const sent = (page) =>
	page.evaluate(
		() =>
			/** @type {{ sent: { shared: { text: string }[], copied: string[], fallbackCopied: string[] } }} */ (
				/** @type {unknown} */ (window)
			).sent
	);

test('with a mouse, Share copies the result and says so', async ({ page }) => {
	await stub(page, { touch: false });
	await shareLevel(page);
	await expect(page.getByText('Copied', { exact: true })).toBeVisible();
	const { shared, copied } = await sent(page);
	expect(shared).toEqual([]);
	expect(copied).toEqual([expect.stringMatching(TEXT)]);
});

test('on a touch screen, Share opens the sheet with the text alone', async ({ page }) => {
	await stub(page, { touch: true });
	await shareLevel(page);
	const { shared, copied } = await sent(page);
	expect(shared).toEqual([{ text: expect.stringMatching(TEXT) }]);
	expect(copied).toEqual([]);
});

for (const [state, sheet] of [
	['refused', 'NotAllowedError'],
	['missing', 'missing']
])
	test(`a share sheet that is ${state} copies the result instead`, async ({ page }) => {
		await stub(page, { touch: true, sheet });
		await shareLevel(page);
		await expect(page.getByText('Copied', { exact: true })).toBeVisible();
		expect((await sent(page)).copied).toEqual([expect.stringMatching(TEXT)]);
	});

for (const [state, sheet] of [
	['closed', 'AbortError'],
	['already open', 'InvalidStateError']
])
	test(`a share sheet that is ${state} does nothing`, async ({ page }) => {
		await stub(page, { touch: true, sheet });
		await shareLevel(page);
		await expect.poll(async () => (await sent(page)).shared.length).toBe(1);
		expect((await sent(page)).copied).toEqual([]);
		await expect(page.getByText('Copied', { exact: true })).toHaveCount(0);
	});

test('a blocked clipboard says the result could not be shared', async ({ page }) => {
	await stub(page, { touch: false, blocked: true });
	await shareLevel(page);
	await expect(page.getByText('Couldn’t share', { exact: true })).toBeVisible();
	await expect(page.getByText('Copied', { exact: true })).toHaveCount(0);
});

test('a rejected Clipboard API falls back to selecting and copying the result via execCommand', async ({
	page
}) => {
	await stub(page, { touch: false, clipboardOnlyBlocked: true });
	await shareLevel(page);
	await expect(page.getByText('Copied', { exact: true })).toBeVisible();
	const { copied, fallbackCopied } = await sent(page);
	expect(copied).toEqual([]);
	expect(fallbackCopied).toEqual([expect.stringMatching(TEXT)]);
});
