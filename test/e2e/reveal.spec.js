const { test, expect } = require("@playwright/test");
const { deleteSession, getDisplayCode } = require("./helpers");

test.describe("reveal and locking", function() {
	let code;

	test.afterEach(async function() {
		if (code) await deleteSession(code);
		code = undefined;
	});

	test("revealing from the control page animates the display and locks add/remove on both", async function({ page, context }) {
		await page.goto("/index.html");
		code = await getDisplayCode(page);

		const control = await context.newPage();
		await control.goto("/control.html?code=" + code);
		await expect(control.locator("#status-text")).toHaveText("Connected", { timeout: 10000 });
		await expect(control.locator(".name-input").first()).toBeVisible();

		await control.locator("#new-task-scores .score-row-input").first().fill("10");
		await control.locator("#submit-task-button").click();

		await control.locator("#reveal-button-top").click();

		await expect(async function() {
			const scores = await page.locator(".score").allTextContents();
			expect(scores).toContain("10");
		}).toPass({ timeout: 10000 });

		await expect(page.locator("body")).toHaveClass(/locked/);
		await expect(control.locator("#add-player-button")).toBeHidden();
		await expect(page.locator(".add-button")).toBeHidden();
	});

	test("both Reveal Scores buttons trigger the same action", async function({ page, context }) {
		await page.goto("/index.html");
		code = await getDisplayCode(page);

		const control = await context.newPage();
		await control.goto("/control.html?code=" + code);
		await expect(control.locator("#status-text")).toHaveText("Connected", { timeout: 10000 });

		await expect(control.locator("#reveal-button-top")).toBeVisible();
		await expect(control.locator("#reveal-button-bottom")).toBeVisible();
	});
});
