const { test, expect } = require("@playwright/test");
const { deleteSession, getDisplayCode } = require("./helpers");

test.describe("task history", function() {
	let code;

	test.afterEach(async function() {
		if (code) await deleteSession(code);
		code = undefined;
	});

	test("submit, edit, and delete tasks recompute totals correctly", async function({ page, context }) {
		await page.goto("/index.html");
		code = await getDisplayCode(page);

		const control = await context.newPage();
		await control.goto("/control.html?code=" + code);
		await expect(control.locator("#status-text")).toHaveText("Connected", { timeout: 10000 });
		// wait for the initial roster render (triggered by this connection's
		// own presence-count broadcast) to settle before typing — otherwise
		// that broadcast's re-render can wipe fields being filled in below
		await expect(control.locator(".name-input").first()).toBeVisible();

		await control.locator("#new-task-name").fill("Cup Stacking");
		await control.locator("#new-task-scores .score-row-input").first().fill("5");
		await control.locator("#submit-task-button").click();
		await expect(control.locator(".total-score").first()).toHaveText("5", { timeout: 10000 });

		await control.locator("#new-task-name").fill("Prize Task");
		await control.locator("#new-task-scores .score-row-input").first().fill("2");
		await control.locator("#submit-task-button").click();
		await expect(control.locator(".total-score").first()).toHaveText("7", { timeout: 10000 });

		// newest first: "Prize Task" (submitted 2nd) should be the first card
		await expect(control.locator(".task-name-input").first()).toHaveValue("Prize Task");
		await expect(control.locator(".task-name-input").nth(1)).toHaveValue("Cup Stacking");

		// edit the older ("Cup Stacking") task's score down to zero — this is
		// the regression case for Firebase pruning empty score objects on
		// write, which used to crash totalFor() on the next read
		// task cards start collapsed (accordion — only one open at a time),
		// so expand this one via its header before interacting with it
		const cupStackingCard = control.locator(".task-card").nth(1);
		await cupStackingCard.locator(".task-card-header").click();
		await cupStackingCard.locator(".score-row-input").first().fill("0");
		await cupStackingCard.getByRole("button", { name: "Save" }).click();
		await expect(control.locator(".total-score").first()).toHaveText("2", { timeout: 10000 });

		// reload the control page to force a fresh read of the now-pruned
		// scores object — NOT the display: reloading it would start an
		// entirely new session with a new code (matches its documented
		// behavior; use the "Resume" flow to survive a display reload,
		// covered separately), which would just orphan this test.
		await control.reload();
		await expect(control.locator(".total-score").first()).toHaveText("2", { timeout: 10000 });

		// delete the newest ("Prize Task") task — expand it first, same as above
		const prizeTaskCard = control.locator(".task-card").first();
		await prizeTaskCard.locator(".task-card-header").click();
		control.once("dialog", function(dialog) { dialog.accept(); });
		await prizeTaskCard.getByRole("button", { name: "Delete" }).click();
		await expect(control.locator(".total-score").first()).toHaveText("0", { timeout: 10000 });
	});
});
