(function() {
	// Must match GAME_HISTORY_KEY in index.js — the only writer of this data.
	var GAME_HISTORY_KEY = "tm-scoreboard-game-history";

	var searchInput = document.querySelector("#search-input");
	var tableWrapper = document.querySelector("#history-table-wrapper");
	var tableBody = document.querySelector("#history-body");
	var emptyMessage = document.querySelector("#empty-message");
	var noResultsMessage = document.querySelector("#no-results-message");
	var headers = document.querySelectorAll("th[data-sort]");

	var sortKey = "startedAt";
	var sortDir = -1; // newest first by default

	function loadGameHistory() {
		try {
			return JSON.parse(localStorage.getItem(GAME_HISTORY_KEY)) || [];
		} catch (e) {
			return [];
		}
	}

	function removeFromGameHistory(code) {
		var games = loadGameHistory().filter(function(g) { return g.code !== code; });
		localStorage.setItem(GAME_HISTORY_KEY, JSON.stringify(games));
	}

	function playerNamesText(entry) {
		var names = (entry.playerNames || []).filter(function(n) { return n; });
		return names.length ? names.join(", ") : "(no players yet)";
	}

	function matchesSearch(entry, query) {
		if (!query) return true;

		if (entry.code.indexOf(query) !== -1) return true;

		return (entry.playerNames || []).some(function(n) {
			return n && n.toLowerCase().indexOf(query) !== -1;
		});
	}

	function compareEntries(a, b) {
		var av, bv;

		if (sortKey === "playerNames") {
			av = playerNamesText(a).toLowerCase();
			bv = playerNamesText(b).toLowerCase();
		} else if (sortKey === "code") {
			av = a.code;
			bv = b.code;
		} else {
			av = a.startedAt;
			bv = b.startedAt;
		}

		if (av < bv) return -1 * sortDir;
		if (av > bv) return 1 * sortDir;
		return 0;
	}

	// Permanently deletes the game from Firebase (not just this device's
	// history list) — requires typing the code back, since this is
	// irreversible and, unlike other deletions in the app, also cuts off
	// anyone else still using that code.
	function deleteGame(entry, button) {
		var typed = window.prompt(
			"Type the code " + entry.code.toUpperCase() + " to permanently delete this game.\n\n" +
			"This can't be undone, and disconnects anyone still using it."
		);
		if (typed === null) return;

		if (typed.trim().toLowerCase() !== entry.code) {
			window.alert("That didn't match " + entry.code.toUpperCase() + " — deletion cancelled.");
			return;
		}

		button.disabled = true;

		TMSync.deleteSession(entry.code).then(function() {
			removeFromGameHistory(entry.code);
			render();
		}).catch(function() {
			window.alert("Couldn't delete the game — check your connection and try again.");
			button.disabled = false;
		});
	}

	function render() {
		var games = loadGameHistory();
		var query = searchInput.value.trim().toLowerCase();
		var rows = games.filter(function(entry) { return matchesSearch(entry, query); });
		rows.sort(compareEntries);

		tableBody.innerHTML = "";

		rows.forEach(function(entry) {
			var tr = document.createElement("tr");

			var codeCell = document.createElement("td");
			var link = document.createElement("a");
			link.className = "code-link";
			link.href = "index.html?code=" + encodeURIComponent(entry.code);
			link.innerText = entry.code;
			codeCell.appendChild(link);

			var dateCell = document.createElement("td");
			dateCell.innerText = new Date(entry.startedAt).toLocaleString();

			var playersCell = document.createElement("td");
			playersCell.innerText = playerNamesText(entry);

			var actionsCell = document.createElement("td");
			var deleteButton = document.createElement("button");
			deleteButton.type = "button";
			deleteButton.className = "delete-game-button";
			deleteButton.innerText = "Delete";
			deleteButton.addEventListener("click", function() {
				deleteGame(entry, deleteButton);
			});
			actionsCell.appendChild(deleteButton);

			tr.appendChild(codeCell);
			tr.appendChild(dateCell);
			tr.appendChild(playersCell);
			tr.appendChild(actionsCell);
			tableBody.appendChild(tr);
		});

		tableWrapper.classList.toggle("hidden", games.length === 0);
		emptyMessage.classList.toggle("hidden", games.length !== 0);
		noResultsMessage.classList.toggle("hidden", games.length === 0 || rows.length !== 0);

		headers.forEach(function(th) {
			th.classList.toggle("sorted-asc", th.dataset.sort === sortKey && sortDir === 1);
			th.classList.toggle("sorted-desc", th.dataset.sort === sortKey && sortDir === -1);
		});
	}

	searchInput.addEventListener("input", render);

	headers.forEach(function(th) {
		th.addEventListener("click", function() {
			var key = th.dataset.sort;

			if (sortKey === key) {
				sortDir *= -1;
			} else {
				sortKey = key;
				sortDir = key === "startedAt" ? -1 : 1;
			}

			render();
		});
	});

	render();
})();
