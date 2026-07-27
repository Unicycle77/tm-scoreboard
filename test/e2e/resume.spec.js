const { test, expect } = require("@playwright/test");
const { deleteSession, getDisplayCode } = require("./helpers");

test.describe("resuming on refresh", function() {
	let code;

	test.afterEach(async function() {
		if (code) await deleteSession(code);
		code = undefined;
	});

	test("refreshing the display resumes the same session instead of creating a new one", async function({ page, context }) {
		await page.goto("/index.html");
		code = await getDisplayCode(page);

		// give this game a shape that a fresh session wouldn't have, so a
		// regression (falling back to startNew() instead of resuming) is
		// caught by roster shape, not just by chance. Removing via the
		// control page avoids the display's own transform animation, which
		// makes its .exit-button flaky to click directly.
		const control = await context.newPage();
		await control.goto("/control.html?code=" + code);
		await expect(control.locator("#status-text")).toHaveText("Connected", { timeout: 10000 });

		control.on("dialog", function(dialog) { dialog.accept(); });
		await control.locator(".delete-button").first().click();
		await expect(control.locator(".delete-button")).toHaveCount(4, { timeout: 10000 });
		await control.locator(".delete-button").first().click();
		await expect(control.locator(".delete-button")).toHaveCount(3, { timeout: 10000 });
		await control.locator(".delete-button").first().click();
		await expect(control.locator(".delete-button")).toHaveCount(2, { timeout: 10000 });

		await expect(page.locator(".contestant")).toHaveCount(2, { timeout: 10000 });
		await control.close();

		await page.reload();

		// resumed roster settles back to 2 — not the 5-contestant
		// placeholder a genuinely fresh game boots with
		await expect(page.locator(".contestant")).toHaveCount(2, { timeout: 10000 });

		// and it's the SAME session code — if the resume had silently
		// fallen back to startNew(), a fresh random code would be stored
		// here instead
		const codeAfterReload = await page.evaluate(function() {
			return localStorage.getItem("tm-scoreboard-last-code");
		});
		expect(codeAfterReload).toBe(code);
	});
});
