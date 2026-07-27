const { test, expect } = require("@playwright/test");
const { deleteSession, readSession, getDisplayCode, waitForCodeChange } = require("./helpers");

function readLocalHistory(page) {
	return page.evaluate(function() {
		try {
			return JSON.parse(localStorage.getItem("tm-scoreboard-game-history")) || [];
		} catch (e) {
			return [];
		}
	});
}

test.describe("game history", function() {
	let code;

	test.afterEach(async function() {
		if (code) await deleteSession(code);
		code = undefined;
	});

	test("a hosted game appears in history with its players, searches, and rejoins by code", async function({ page, context }) {
		await page.goto("/index.html");
		code = await getDisplayCode(page);

		const control = await context.newPage();
		await control.goto("/control.html?code=" + code);
		await expect(control.locator("#status-text")).toHaveText("Connected", { timeout: 10000 });

		await control.locator(".name-input").first().fill("Alice");
		await control.locator(".name-input").first().blur();
		await control.locator(".name-input").nth(1).fill("Bob");
		await control.locator(".name-input").nth(1).blur();

		await expect.poll(async function() {
			var games = await readLocalHistory(page);
			var entry = games.filter(function(g) { return g.code === code; })[0];
			return entry && entry.playerNames;
		}, { timeout: 10000 }).toEqual(["Alice", "Bob", "", "", ""]);

		await control.close();

		await page.goto("/history.html");
		await expect(page.locator("#history-table tbody tr")).toHaveCount(1);
		await expect(page.locator("#history-table")).toContainText("Alice, Bob");
		await expect(page.locator(".code-link")).toHaveText(code);

		// search filters by player name
		await page.locator("#search-input").fill("nobody-with-this-name");
		await expect(page.locator("#no-results-message")).toBeVisible();
		await expect(page.locator("#history-table tbody tr")).toHaveCount(0);

		await page.locator("#search-input").fill("Alice");
		await expect(page.locator("#history-table tbody tr")).toHaveCount(1);

		// clicking the code rejoins that exact game
		await page.locator(".code-link").click();
		await expect(page).toHaveURL(/\/index\.html$/); // ?code= is consumed and stripped
		await expect(page.locator(".contestant")).toHaveCount(5, { timeout: 10000 });
	});

	test("New Game discarding an untouched game also removes it from history", async function({ page }) {
		await page.goto("/index.html");
		code = await getDisplayCode(page);

		await expect.poll(async function() {
			return (await readLocalHistory(page)).map(function(g) { return g.code; });
		}, { timeout: 10000 }).toContain(code);

		page.once("dialog", function(dialog) { dialog.accept(); });
		await page.locator("#new-game-button").click();

		var newCode = await waitForCodeChange(page, code);

		var historyAfter = await readLocalHistory(page);
		var codes = historyAfter.map(function(g) { return g.code; });

		expect(codes).not.toContain(code);
		expect(codes).toContain(newCode);

		code = newCode;
	});

	test("deleting a game requires typing the matching code, and leaves it alone on a mismatch", async function({ page }) {
		await page.goto("/index.html");
		code = await getDisplayCode(page);

		await expect.poll(async function() {
			return (await readLocalHistory(page)).map(function(g) { return g.code; });
		}, { timeout: 10000 }).toContain(code);

		await page.goto("/history.html");

		page.on("dialog", function(dialog) {
			if (dialog.type() === "prompt") {
				dialog.accept("wrong-code");
			} else {
				dialog.accept();
			}
		});
		await page.locator(".delete-game-button").click();

		// nothing removed: still in Firebase and still listed locally
		expect(await readSession(code)).not.toBeNull();
		await expect(page.locator(".code-link")).toHaveText(code);
	});

	test("deleting a game with the matching code removes it from Firebase and history", async function({ page }) {
		await page.goto("/index.html");
		code = await getDisplayCode(page);

		await expect.poll(async function() {
			return (await readLocalHistory(page)).map(function(g) { return g.code; });
		}, { timeout: 10000 }).toContain(code);

		await page.goto("/history.html");

		page.on("dialog", function(dialog) {
			if (dialog.type() === "prompt") {
				dialog.accept(code);
			} else {
				dialog.accept();
			}
		});
		await page.locator(".delete-game-button").click();

		await expect(page.locator("#empty-message")).toBeVisible({ timeout: 10000 });

		expect(await readSession(code)).toBeNull();
		expect((await readLocalHistory(page)).map(function(g) { return g.code; })).not.toContain(code);

		code = undefined; // already gone, afterEach's cleanup DELETE is unnecessary
	});
});
