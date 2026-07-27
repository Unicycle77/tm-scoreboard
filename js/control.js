(function() {
	var connectScreen = document.querySelector("#connect-screen");
	var connectForm = document.querySelector("#connect-form");
	var codeInput = document.querySelector("#code-input");
	var connectError = document.querySelector("#connect-error");
	var cancelConnectButton = document.querySelector("#cancel-connect-button");

	var controlScreen = document.querySelector("#control-screen");
	var statusText = document.querySelector("#status-text");
	var statusCodeEl = document.querySelector("#status-code");
	var codeToggleButton = document.querySelector("#code-toggle-button");
	var reconnectButton = document.querySelector("#reconnect-button");
	var disconnectButton = document.querySelector("#disconnect-button");
	var roster = document.querySelector("#roster");
	var addPlayerButton = document.querySelector("#add-player-button");
	var taskHistory = document.querySelector("#task-history");
	var newTaskNameInput = document.querySelector("#new-task-name");
	var newTaskScoresEl = document.querySelector("#new-task-scores");
	var submitTaskButton = document.querySelector("#submit-task-button");
	var revealButtons = document.querySelectorAll(".reveal-button");
	var photoInput = document.querySelector("#photo-input");

	var session = null;
	var state = { contestants: [], tasks: [] };
	var photoTargetId = null;
	var currentCode = "";
	var lastConnectedCode = "";
	var expandedTaskId = null;

	function resizeImageFile(file, maxDim, quality) {
		return new Promise(function(resolve, reject) {
			var reader = new FileReader();

			reader.onload = function() {
				var img = new Image();

				img.onload = function() {
					var scale = Math.min(1, maxDim / Math.max(img.width, img.height));
					var canvas = document.createElement("canvas");
					canvas.width = Math.round(img.width * scale);
					canvas.height = Math.round(img.height * scale);

					var ctx = canvas.getContext("2d");
					ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

					resolve(canvas.toDataURL("image/jpeg", quality));
				};

				img.onerror = reject;
				img.src = reader.result;
			};

			reader.onerror = reject;
			reader.readAsDataURL(file);
		});
	}

	function setStatus(text, showReconnect) {
		statusText.innerText = text;
		reconnectButton.classList.toggle("hidden", !showReconnect);
	}

	function renderScoreInputs(container, existingScores) {
		container.innerHTML = "";

		(state.contestants || []).forEach(function(con, index) {
			var row = document.createElement("div");
			row.classList.add("score-row");

			var label = document.createElement("span");
			label.classList.add("score-row-label");
			label.innerText = con.name || ("Player " + (index + 1));

			var input = document.createElement("input");
			input.type = "number";
			input.classList.add("score-row-input");
			input.placeholder = "0";
			input.dataset.id = con.id;

			if (existingScores && existingScores[con.id]) {
				input.value = existingScores[con.id];
			}

			row.appendChild(label);
			row.appendChild(input);
			container.appendChild(row);
		});
	}

	function collectScores(container) {
		var scores = {};

		container.querySelectorAll(".score-row-input").forEach(function(input) {
			var val = parseFloat(input.value);
			if (!isNaN(val) && val !== 0) scores[input.dataset.id] = val;
		});

		return scores;
	}

	function renderRoster() {
		roster.innerHTML = "";

		(state.contestants || []).forEach(function(con) {
			var row = document.createElement("div");
			row.classList.add("roster-row");

			var thumb = document.createElement("div");
			thumb.classList.add("thumb");
			thumb.style.backgroundImage = "url(" + con.image + ")";
			thumb.addEventListener("click", function() {
				photoTargetId = con.id;
				photoInput.click();
			});

			var nameInput = document.createElement("input");
			nameInput.classList.add("name-input");
			nameInput.type = "text";
			nameInput.placeholder = "Name";
			nameInput.value = con.name || "";
			nameInput.addEventListener("change", function() {
				session.send("renameContestant", { id: con.id, name: nameInput.value });
			});

			var total = document.createElement("div");
			total.classList.add("total-score");
			total.innerText = TMScoring.totalFor(state.tasks || [], con.id);

			row.appendChild(thumb);
			row.appendChild(nameInput);
			row.appendChild(total);

			var del = document.createElement("button");
			del.classList.add("delete-button");
			del.setAttribute("aria-label", "Remove player");
			del.innerHTML = '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 2L12 12M12 2L2 12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
			del.addEventListener("click", function() {
				if (confirm("Remove this player? This can't be undone.")) {
					session.send("removeContestant", { id: con.id });
				}
			});
			row.appendChild(del);

			roster.appendChild(row);
		});
	}

	function renderTaskHistory() {
		taskHistory.innerHTML = "";

		(state.tasks || []).map(function(task, i) {
			return { task: task, position: i + 1 };
		}).reverse().forEach(function(entry) {
			var task = entry.task;
			var isExpanded = task.id === expandedTaskId;

			var card = document.createElement("div");
			card.classList.add("task-card");
			card.classList.toggle("expanded", isExpanded);

			var header = document.createElement("div");
			header.classList.add("task-card-header");

			var title = document.createElement("span");
			title.classList.add("task-card-title");
			title.innerText = task.name || ("Task " + entry.position);

			var chevron = document.createElement("span");
			chevron.classList.add("task-card-chevron");
			chevron.innerText = "▾";

			header.appendChild(title);
			header.appendChild(chevron);
			header.addEventListener("click", function() {
				expandedTaskId = isExpanded ? null : task.id;
				renderTaskHistory();
			});

			var body = document.createElement("div");
			body.classList.add("task-card-body");

			var nameInput = document.createElement("input");
			nameInput.type = "text";
			nameInput.classList.add("task-name-input");
			nameInput.placeholder = "Task " + entry.position;
			nameInput.value = task.name || "";

			var scoresEl = document.createElement("div");
			renderScoreInputs(scoresEl, task.scores);

			var actions = document.createElement("div");
			actions.classList.add("task-card-actions");

			var saveButton = document.createElement("button");
			saveButton.innerText = "Save";
			saveButton.addEventListener("click", function() {
				session.send("saveTask", {
					id: task.id,
					name: nameInput.value,
					scores: collectScores(scoresEl)
				});
			});

			var deleteButton = document.createElement("button");
			deleteButton.classList.add("task-delete-button");
			deleteButton.innerText = "Delete";
			deleteButton.addEventListener("click", function() {
				if (confirm("Delete this task? This can't be undone.")) {
					session.send("removeTask", { id: task.id });
				}
			});

			actions.appendChild(saveButton);
			actions.appendChild(deleteButton);

			body.appendChild(nameInput);
			body.appendChild(scoresEl);
			body.appendChild(actions);

			card.appendChild(header);
			card.appendChild(body);

			taskHistory.appendChild(card);
		});
	}

	function renderNewTask() {
		newTaskNameInput.placeholder = "Task " + ((state.tasks || []).length + 1);
		newTaskNameInput.value = "";
		renderScoreInputs(newTaskScoresEl, {});
	}

	function render() {
		renderRoster();
		renderTaskHistory();
		renderNewTask();
	}

	function connect(code) {
		setStatus("Connecting…", false);

		currentCode = code;
		statusCodeEl.innerText = code;
		statusCodeEl.classList.add("hidden");
		codeToggleButton.innerText = "Show Code";

		session = TMSync.join(code, {
			onOpen: function() {
				connectScreen.classList.add("hidden");
				controlScreen.classList.remove("hidden");
				setStatus("Connected", false);

				lastConnectedCode = code;

				var params = new URLSearchParams(location.search);
				params.set("code", code);
				history.replaceState(null, "", "?" + params.toString());
			},
			onDisconnected: function() {
				setStatus("Disconnected", true);
			},
			onError: function(err) {
				console.error("TMSync join error", err);

				var reason = (err && (err.type || err.code)) ? " (" + (err.type || err.code) + ")" : "";

				if (controlScreen.classList.contains("hidden")) {
					connectError.innerText = "Couldn't connect" + reason + " — check the code and try again.";
				} else {
					setStatus("Connection error" + reason, true);
				}
			}
		});

		session.on("state", function(payload) {
			state = payload;
			render();
		});
	}

	connectForm.addEventListener("submit", function(evt) {
		evt.preventDefault();

		var code = codeInput.value.trim();
		if (!code) return;
		connectError.innerText = "";
		connect(code);
	});

	reconnectButton.addEventListener("click", function() {
		if (session) session.reconnect();
	});

	codeToggleButton.addEventListener("click", function() {
		var showing = !statusCodeEl.classList.contains("hidden");
		statusCodeEl.classList.toggle("hidden", showing);
		codeToggleButton.innerText = showing ? "Show Code" : "Hide Code";
	});

	disconnectButton.addEventListener("click", function() {
		if (session) {
			session.leave();
			session = null;
		}

		state = { contestants: [], tasks: [] };
		render();

		currentCode = "";
		statusCodeEl.innerText = "";
		statusCodeEl.classList.add("hidden");
		codeToggleButton.innerText = "Show Code";

		controlScreen.classList.add("hidden");
		connectScreen.classList.remove("hidden");
		connectError.innerText = "";
		codeInput.value = "";
		cancelConnectButton.classList.toggle("hidden", !lastConnectedCode);

		history.replaceState(null, "", location.pathname);
	});

	cancelConnectButton.addEventListener("click", function() {
		connectError.innerText = "";
		connect(lastConnectedCode);
	});

	addPlayerButton.addEventListener("click", function() {
		session.send("addContestant");
	});

	submitTaskButton.addEventListener("click", function() {
		var scores = collectScores(newTaskScoresEl);
		if (Object.keys(scores).length === 0) return;

		session.send("saveTask", { id: null, name: newTaskNameInput.value, scores: scores });
		renderNewTask();
	});

	revealButtons.forEach(function(button) {
		button.addEventListener("click", function() {
			session.send("play");
		});
	});

	photoInput.addEventListener("change", function() {
		if (!photoInput.files || !photoInput.files[0] || photoTargetId == null) return;

		resizeImageFile(photoInput.files[0], 400, 0.7).then(function(dataUrl) {
			session.send("setImage", { id: photoTargetId, image: dataUrl });
			photoInput.value = "";
		});
	});

	var initialCode = new URLSearchParams(location.search).get("code");

	if (initialCode) {
		codeInput.value = initialCode;
		connect(initialCode);
	}
})();
