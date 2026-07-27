const { test, expect } = require("@playwright/test");
const { deleteSession, getDisplayCode } = require("./helpers");

test.describe("reveal", function() {
	let code;

	test.afterEach(async function() {
		if (code) await deleteSession(code);
		code = undefined;
	});

	test("revealing locks the display's own add/remove UI, but control can still add/remove players afterward", async function({ page, context }) {
		await page.goto("/index.html");
		code = await getDisplayCode(page);

		const control = await context.newPage();
		await control.goto("/control.html?code=" + code);
		await expect(control.locator("#status-text")).toHaveText("Connected", { timeout: 10000 });
		await expect(control.locator(".name-input").first()).toBeVisible();

		await control.locator("#new-task-scores .score-row-input").first().fill("10");
		await control.locator("#submit-task-button").click();

		await control.locator("#reveal-button").click();

		await expect(async function() {
			const scores = await page.locator(".score").allTextContents();
			expect(scores).toContain("10");
		}).toPass({ timeout: 10000 });

		// the display's own local add/exit buttons are hidden once locked...
		await expect(page.locator(".add-button")).toBeHidden();
		await expect(page.locator(".exit-button").first()).toBeHidden();

		// ...but the control page can still add/remove players, which
		// bypasses the display's lock (only its own local UI respects it)
		await expect(control.locator("#add-player-button")).toBeVisible();

		const countBefore = await page.locator(".contestant").count();
		await control.locator("#add-player-button").click();
		await expect(page.locator(".contestant")).toHaveCount(countBefore + 1, { timeout: 10000 });

		control.once("dialog", function(dialog) { dialog.accept(); });
		await control.locator(".delete-button").last().click();
		await expect(page.locator(".contestant")).toHaveCount(countBefore, { timeout: 10000 });
	});

	test("the single Reveal Scores button stays pinned to the top of the window while scrolling", async function({ page, context }) {
		await page.goto("/index.html");
		code = await getDisplayCode(page);

		const control = await context.newPage();
		// narrow/short viewport: below the two-column breakpoint, and short
		// enough that the stacked layout overflows and actually scrolls —
		// otherwise there'd be nothing to prove the pinning against
		await control.setViewportSize({ width: 400, height: 500 });
		await control.goto("/control.html?code=" + code);
		await expect(control.locator("#status-text")).toHaveText("Connected", { timeout: 10000 });

		const revealButton = control.locator("#reveal-button");
		await expect(revealButton).toBeVisible();
		await expect(revealButton).toHaveCSS("position", "sticky");

		// scroll the page and confirm it's still pinned to the very top,
		// not just styled that way
		await control.evaluate(function() { window.scrollTo(0, 300); });
		await expect(async function() {
			const box = await revealButton.boundingBox();
			expect(box.y).toBe(0);
		}).toPass({ timeout: 5000 });
	});
});
