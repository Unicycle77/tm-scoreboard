const { test, expect } = require("@playwright/test");
const { deleteSession, getDisplayCode } = require("./helpers");

test.describe("pairing", function() {
	let code;

	test.afterEach(async function() {
		if (code) await deleteSession(code);
		code = undefined;
	});

	test("control page can pair with the display via its shown code", async function({ page, context }) {
		await page.goto("/index.html");

		code = await getDisplayCode(page);
		expect(code).toMatch(/^tms-[23456789abcdefghjkmnpqrstuvwxyz]{4}$/);

		const control = await context.newPage();
		await control.goto("/control.html?code=" + code);

		await expect(control.locator("#status-text")).toHaveText("Connected", { timeout: 10000 });
		await expect(page.locator("#pairing-status")).toHaveText("1 device connected", { timeout: 10000 });
	});

	test("control page shows a clear error for an unknown code", async function({ page }) {
		await page.goto("/control.html");

		await page.locator("#code-input").fill("tms-0000");
		await page.locator("#connect-button").click();

		await expect(page.locator("#connect-error")).toContainText("session-not-found", { timeout: 10000 });
	});
});
