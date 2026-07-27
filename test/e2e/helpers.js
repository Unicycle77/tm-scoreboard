const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { expect } = require("@playwright/test");

// Opens the pairing overlay and waits for the code to actually populate —
// it's set asynchronously (after the session's Firebase write resolves),
// so reading #pairing-code's text immediately after the click can race
// and return an empty string.
async function getDisplayCode(page) {
	await page.locator("#pairing-button").click();
	await expect(page.locator("#pairing-code")).not.toHaveText("", { timeout: 10000 });
	// #pairing-code is styled with text-transform: uppercase for display,
	// which innerText reflects — lowercase it back to the actual code used
	// as the Firebase session key.
	var text = await page.locator("#pairing-code").innerText();
	return text.toLowerCase();
}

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

// js/firebase-config.js just assigns `window.TM_FIREBASE_CONFIG` — it's a
// gitignored file, not a module, so we evaluate it in an isolated VM
// context to pull out the config object without touching the real
// Node global scope.
function loadFirebaseConfig() {
	var filePath = path.join(__dirname, "..", "..", "js", "firebase-config.js");

	if (!fs.existsSync(filePath)) {
		throw new Error(
			"js/firebase-config.js not found. Copy js/firebase-config.example.js to " +
			"js/firebase-config.js and fill in your Firebase project's config to run e2e tests."
		);
	}

	var code = fs.readFileSync(filePath, "utf8");
	var sandbox = { window: {} };
	vm.createContext(sandbox);
	vm.runInContext(code, sandbox);
	return sandbox.window.TM_FIREBASE_CONFIG;
}

// The RTDB security rules allow open read/write under sessions/$code, so
// a plain REST DELETE (no admin credentials) is enough to clean up after
// a test — no Firebase emulator or admin SDK needed.
async function deleteSession(code) {
	var config = loadFirebaseConfig();
	await fetch(config.databaseURL + "/sessions/" + code + ".json", { method: "DELETE" });
}

async function readSession(code) {
	var config = loadFirebaseConfig();
	var res = await fetch(config.databaseURL + "/sessions/" + code + ".json");
	return res.json();
}

async function writeSession(code, data) {
	var config = loadFirebaseConfig();
	await fetch(config.databaseURL + "/sessions/" + code + ".json", {
		method: "PUT",
		body: JSON.stringify(data)
	});
}

module.exports = {
	loadFirebaseConfig: loadFirebaseConfig,
	deleteSession: deleteSession,
	readSession: readSession,
	writeSession: writeSession,
	getDisplayCode: getDisplayCode,
	waitForCodeChange: waitForCodeChange
};
