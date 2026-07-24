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
		expect(code).toMatch(/^[23456789abcdefghjkmnpqrstuvwxyz]{4}$/);

		const control = await context.newPage();
		await control.goto("/control.html?code=" + code);

		await expect(control.locator("#status-text")).toHaveText("Connected", { timeout: 10000 });
		await expect(page.locator("#pairing-status")).toHaveText("1 device connected", { timeout: 10000 });
	});

	test("control page joins regardless of the code's case, and always shows codes uppercase", async function({ page, context }) {
		await page.goto("/index.html");

		// getDisplayCode() lowercases what it reads back (see helpers.js), so
		// re-read the raw rendered text here to check the visual case directly.
		code = await getDisplayCode(page);
		expect(await page.locator("#pairing-code").innerText()).toBe(code.toUpperCase());

		const control = await context.newPage();
		await control.goto("/control.html?code=" + code.toUpperCase());

		await expect(control.locator("#status-text")).toHaveText("Connected", { timeout: 10000 });

		await control.locator("#code-toggle-button").click();
		expect(await control.locator("#status-code").innerText()).toBe(code.toUpperCase());
	});

	test("control page shows a clear error for an unknown code", async function({ page }) {
		await page.goto("/control.html");

		await page.locator("#code-input").fill("0000");
		await page.locator("#connect-button").click();

		await expect(page.locator("#connect-error")).toContainText("session-not-found", { timeout: 10000 });
	});
});
