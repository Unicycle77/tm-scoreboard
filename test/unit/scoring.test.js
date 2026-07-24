const test = require("node:test");
const assert = require("node:assert/strict");
const TMScoring = require("../../js/scoring.js");

test("totalFor", async function(t) {
	await t.test("sums a contestant's points across all tasks", function() {
		var tasks = [
			{ id: 1, name: "", scores: { 1: 5, 2: 3 } },
			{ id: 2, name: "", scores: { 1: 2 } }
		];

		assert.equal(TMScoring.totalFor(tasks, 1), 7);
		assert.equal(TMScoring.totalFor(tasks, 2), 3);
	});

	await t.test("returns 0 for an empty task list", function() {
		assert.equal(TMScoring.totalFor([], 1), 0);
	});

	await t.test("returns 0 for a contestant with no entries in any task", function() {
		var tasks = [{ id: 1, name: "", scores: { 2: 5 } }];
		assert.equal(TMScoring.totalFor(tasks, 1), 0);
	});

	await t.test("does not throw when a task's scores is undefined (Firebase prunes empty objects on write)", function() {
		var tasks = [
			{ id: 1, name: "", scores: undefined },
			{ id: 2, name: "", scores: { 1: 4 } }
		];

		assert.equal(TMScoring.totalFor(tasks, 1), 4);
	});
});

test("computeScores", function() {
	var contestants = [{ id: 1, score: 0 }, { id: 2, score: 0 }];
	var tasks = [
		{ id: 1, name: "", scores: { 1: 5, 2: 3 } },
		{ id: 2, name: "", scores: { 1: 2 } }
	];

	var result = TMScoring.computeScores(contestants, tasks);

	assert.equal(contestants[0].score, 7);
	assert.equal(contestants[1].score, 3);
	// mutates the same objects in place (index.js keeps live DOM
	// references keyed to contestant identity)
	assert.equal(result, undefined);

	var deleted = TMScoring.applyRemoveTask(tasks, 2).tasks;
	TMScoring.computeScores(contestants, deleted);
	assert.equal(contestants[0].score, 5);
	assert.equal(contestants[1].score, 3);
});

test("applySaveTask", async function(t) {
	await t.test("appends a new task when id is null", function() {
		var tasks = [{ id: 1, name: "Task 1", scores: { 1: 5 } }];
		var result = TMScoring.applySaveTask(tasks, 2, { id: null, name: "Task 2", scores: { 1: 3 } });

		assert.equal(result.tasks.length, 2);
		assert.deepEqual(result.tasks[1], { id: 2, name: "Task 2", scores: { 1: 3 } });
		assert.equal(result.nextTaskId, 3);
		// pure: original array untouched
		assert.equal(tasks.length, 1);
	});

	await t.test("updates an existing task in place by id, without bumping the id counter", function() {
		var tasks = [
			{ id: 1, name: "Old name", scores: { 1: 5 } },
			{ id: 2, name: "Other", scores: { 1: 1 } }
		];
		var result = TMScoring.applySaveTask(tasks, 3, { id: 1, name: "New name", scores: { 1: 9 } });

		assert.equal(result.tasks.length, 2);
		assert.deepEqual(result.tasks[0], { id: 1, name: "New name", scores: { 1: 9 } });
		assert.deepEqual(result.tasks[1], tasks[1]);
		assert.equal(result.nextTaskId, 3);
	});

	await t.test("falls through to create-new when payload.id doesn't match any existing task", function() {
		var tasks = [{ id: 1, name: "Task 1", scores: {} }];
		var result = TMScoring.applySaveTask(tasks, 5, { id: 99, name: "Ghost", scores: { 1: 1 } });

		assert.equal(result.tasks.length, 2);
		assert.equal(result.tasks[1].id, 5);
		assert.equal(result.nextTaskId, 6);
	});

	await t.test("defaults a missing name/scores to empty", function() {
		var result = TMScoring.applySaveTask([], 1, { id: null });
		assert.deepEqual(result.tasks[0], { id: 1, name: "", scores: {} });
	});
});

test("applyRemoveTask", async function(t) {
	await t.test("removes the matching task and preserves order of the rest", function() {
		var tasks = [
			{ id: 1, name: "A", scores: {} },
			{ id: 2, name: "B", scores: {} },
			{ id: 3, name: "C", scores: {} }
		];
		var result = TMScoring.applyRemoveTask(tasks, 2);

		assert.equal(result.removed, true);
		assert.deepEqual(result.tasks.map(function(t) { return t.id; }), [1, 3]);
	});

	await t.test("is a no-op (same reference) for an unknown id", function() {
		var tasks = [{ id: 1, name: "A", scores: {} }];
		var result = TMScoring.applyRemoveTask(tasks, 999);

		assert.equal(result.removed, false);
		assert.equal(result.tasks, tasks);
	});
});
