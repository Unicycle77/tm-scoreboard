/*
 * Pure task/score logic shared by index.js (display) and control.js
 * (control). No DOM or Firebase dependency, so it's directly
 * unit-testable. Works both as a plain <script> global
 * (window.TMScoring) and as a require()-able CommonJS module for
 * Node-based tests — no bundler/transpiler needed either way.
 */
(function(root) {
	function totalFor(tasks, id) {
		var sum = 0;

		for (var i = 0; i < tasks.length; ++i) {
			// A task's scores can come back from Firebase as `undefined`
			// (not `{}`) after a round trip, since Realtime Database prunes
			// empty objects on write — guard scores itself, not just the
			// lookup into it.
			sum += (tasks[i].scores || {})[id] || 0;
		}

		return sum;
	}

	// Mutates each contestant's .score in place (matches the existing
	// display behavior) rather than returning new objects, since the
	// display keeps live DOM references keyed to contestant identity.
	function computeScores(contestants, tasks) {
		contestants.forEach(function(con) {
			con.score = totalFor(tasks, con.id);
		});
	}

	// Pure: returns { tasks, nextTaskId } rather than mutating the input.
	// Updates the task matching payload.id in place if found; otherwise
	// appends a new task (including when payload.id doesn't match any
	// existing task, e.g. a race with a concurrent delete).
	function applySaveTask(tasks, nextTaskId, payload) {
		var existing = payload.id != null ? tasks.find(function(t) { return t.id === payload.id; }) : null;

		if (existing) {
			var updated = tasks.map(function(t) {
				return t.id === existing.id
					? { id: t.id, name: payload.name || "", scores: payload.scores || {} }
					: t;
			});

			return { tasks: updated, nextTaskId: nextTaskId };
		}

		var newTask = { id: nextTaskId, name: payload.name || "", scores: payload.scores || {} };
		return { tasks: tasks.concat([newTask]), nextTaskId: nextTaskId + 1 };
	}

	// Pure: returns { tasks, removed }. When id isn't found, returns the
	// same tasks reference (removed: false) so callers can skip
	// recompute/broadcast exactly like today's no-op-on-unknown-id.
	function applyRemoveTask(tasks, id) {
		var idx = tasks.findIndex(function(t) { return t.id === id; });
		if (idx === -1) return { tasks: tasks, removed: false };

		return { tasks: tasks.slice(0, idx).concat(tasks.slice(idx + 1)), removed: true };
	}

	var api = {
		totalFor: totalFor,
		computeScores: computeScores,
		applySaveTask: applySaveTask,
		applyRemoveTask: applyRemoveTask
	};

	if (typeof module !== "undefined" && module.exports) {
		module.exports = api;
	} else {
		root.TMScoring = api;
	}
})(typeof window !== "undefined" ? window : this);
