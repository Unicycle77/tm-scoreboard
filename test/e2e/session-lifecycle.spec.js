const { test, expect } = require("@playwright/test");
const { deleteSession, readSession, writeSession, getDisplayCode } = require("./helpers");

// getDisplayCode() waits for the code to go from empty to populated, which
// isn't a useful wait once the overlay is already open and showing a
// previous code — it'd resolve immediately on the still-present old text.
// This instead waits for the displayed code to change away from it.
//
// toHaveText()'s built-in comparison reads the raw (lowercase) underlying
// text, not the CSS text-transform: uppercase rendering that a direct
// .innerText() read reflects — comparing against the uppercase code here
// would never match the old value in the first place, making the assertion
// pass immediately regardless of whether the code actually changed yet.
async function waitForCodeChange(page, previousCode) {
	await expect(page.locator("#pairing-code")).not.toHaveText(previousCode, { timeout: 10000 });
	var text = await page.locator("#pairing-code").innerText();
	return text.toLowerCase();
}

test.describe("session lifecycle", function() {
	let code;

	test.afterEach(async function() {
		if (code) await deleteSession(code);
		code = undefined;
	});

	test("a colliding random code is retried instead of overwriting the existing session", async function({ page }) {
		// force randomCode()'s first attempt to land on "222222" and its retry
		// on "hhhhhh" (Math.random() -> 0 picks charset index 0 six times in a
		// row; 0.5 picks index 15) so the collision is deterministic instead
		// of an astronomically unlikely shot
		await page.addInitScript(function() {
			var calls = 0;
			Math.random = function() {
				calls++;
				return calls <= 6 ? 0 : 0.5;
			};
		});

		const collidingMarker = { createdAt: 1, sentinel: "pre-existing-game" };
		await writeSession("222222", collidingMarker);

		await page.goto("/index.html");
		code = await getDisplayCode(page);

		expect(code).toBe("hhhhhh"); // took the retry, not the colliding code

		const collidingSession = await readSession("222222");
		expect(collidingSession).toEqual(collidingMarker); // left untouched

		await deleteSession("222222");
	});

	test("New Game discards an untouched game but keeps a customized one resumable", async function({ page, context }) {
		await page.goto("/index.html");
		code = await getDisplayCode(page);
		const untouchedCode = code;

		page.once("dialog", function(dialog) { dialog.accept(); });
		await page.locator("#new-game-button").click();

		code = await waitForCodeChange(page, untouchedCode);

		await expect(async function() {
			expect(await readSession(untouchedCode)).toBeNull();
		}).toPass({ timeout: 10000 });

		// this second game gets customized before New Game is clicked again,
		// so it should NOT be discarded
		const customizedCode = code;

		const control = await context.newPage();
		await control.goto("/control.html?code=" + customizedCode);
		await expect(control.locator("#status-text")).toHaveText("Connected", { timeout: 10000 });

		// New Game resets to zero contestants (unlike a fresh boot's 5
		// placeholders), so add one before there's a roster row to rename
		await control.locator("#add-player-button").click();
		await expect(control.locator(".name-input")).toHaveCount(1, { timeout: 10000 });
		await control.locator(".name-input").first().fill("Kept Around");
		await control.locator(".name-input").first().blur();
		await expect.poll(async function() {
			return (await readSession(customizedCode)).broadcast.payload.contestants[0].name;
		}, { timeout: 10000 }).toBe("Kept Around");
		await control.close();

		page.once("dialog", function(dialog) { dialog.accept(); });
		await page.locator("#new-game-button").click();

		code = await waitForCodeChange(page, customizedCode);

		const kept = await readSession(customizedCode);
		expect(kept).not.toBeNull();
		expect(kept.broadcast.payload.contestants[0].name).toBe("Kept Around");

		await deleteSession(customizedCode);
	});
});
