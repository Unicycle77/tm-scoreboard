// @ts-check
const path = require("node:path");
const { defineConfig } = require("@playwright/test");

module.exports = defineConfig({
	testDir: "./test/e2e",
	// These tests hit a real, shared Firebase project rather than an
	// isolated local backend — running many at once opens a burst of
	// simultaneous WebSocket connections against it and caused flaky
	// timeouts. Run serially instead; this suite is small enough that
	// the extra wall-clock time doesn't matter.
	fullyParallel: false,
	workers: 1,
	use: {
		baseURL: "http://localhost:8420"
	},
	webServer: {
		command: "python3 -m http.server 8420",
		cwd: path.join(__dirname),
		url: "http://localhost:8420/index.html",
		reuseExistingServer: !process.env.CI
	}
});
