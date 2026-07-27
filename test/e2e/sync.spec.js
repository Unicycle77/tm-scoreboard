const { test, expect } = require("@playwright/test");
const { deleteSession, getDisplayCode } = require("./helpers");

test.describe("roster sync between display and control", function() {
	let code;

	test.afterEach(async function() {
		if (code) await deleteSession(code);
		code = undefined;
	});

	test("rename persists, add/remove propagate to the display", async function({ page, context }) {
		await page.goto("/index.html");
		code = await getDisplayCode(page);

		const control = await context.newPage();
		await control.goto("/control.html?code=" + code);
		await expect(control.locator("#status-text")).toHaveText("Connected", { timeout: 10000 });

		await control.locator(".name-input").first().fill("Alice");
		await control.locator(".name-input").first().blur();

		// name is control-only (never rendered on the display), so the only
		// way to confirm it persisted is reading it back after a reconnect
		await control.reload();
		await expect(control.locator(".name-input").first()).toHaveValue("Alice", { timeout: 10000 });

		const initialCount = await page.locator(".contestant").count();

		await control.locator("#add-player-button").click();
		await expect(page.locator(".contestant")).toHaveCount(initialCount + 1, { timeout: 10000 });

		control.once("dialog", function(dialog) { dialog.accept(); });
		await control.locator(".delete-button").last().click();
		await expect(page.locator(".contestant")).toHaveCount(initialCount, { timeout: 10000 });
	});
});
