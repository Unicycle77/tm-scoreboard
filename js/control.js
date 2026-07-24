(function() {
	var connectScreen = document.querySelector("#connect-screen");
	var codeInput = document.querySelector("#code-input");
	var connectButton = document.querySelector("#connect-button");
	var connectError = document.querySelector("#connect-error");

	var controlScreen = document.querySelector("#control-screen");
	var statusText = document.querySelector("#status-text");
	var reconnectButton = document.querySelector("#reconnect-button");
	var roster = document.querySelector("#roster");
	var addPlayerButton = document.querySelector("#add-player-button");
	var taskLabel = document.querySelector("#task-label");
	var submitTaskButton = document.querySelector("#submit-task-button");
	var revealButton = document.querySelector("#reveal-button");
	var photoInput = document.querySelector("#photo-input");

	var session = null;
	var state = { contestants: [], locked: false };
	var taskNumber = 1;
	var photoTargetId = null;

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

	function renderRoster() {
		roster.innerHTML = "";

		state.contestants.forEach(function(con) {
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
			total.innerText = con.score;

			var deltaInput = document.createElement("input");
			deltaInput.classList.add("delta-input");
			deltaInput.type = "number";
			deltaInput.placeholder = "+/-";
			deltaInput.dataset.id = con.id;

			row.appendChild(thumb);
			row.appendChild(nameInput);
			row.appendChild(total);
			row.appendChild(deltaInput);

			if (!state.locked) {
				var del = document.createElement("button");
				del.classList.add("delete-button");
				del.innerText = "×";
				del.addEventListener("click", function() {
					session.send("removeContestant", { id: con.id });
				});
				row.appendChild(del);
			}

			roster.appendChild(row);
		});

		addPlayerButton.classList.toggle("hidden", state.locked);
	}

	function connect(code) {
		setStatus("Connecting…", false);

		session = TMSync.join(code, {
			onOpen: function() {
				connectScreen.classList.add("hidden");
				controlScreen.classList.remove("hidden");
				setStatus("Connected", false);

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
			renderRoster();
		});
	}

	connectButton.addEventListener("click", function() {
		var code = codeInput.value.trim().toLowerCase();
		if (!code) return;
		connectError.innerText = "";
		connect(code);
	});

	reconnectButton.addEventListener("click", function() {
		if (session) session.reconnect();
	});

	addPlayerButton.addEventListener("click", function() {
		session.send("addContestant");
	});

	submitTaskButton.addEventListener("click", function() {
		var deltas = {};
		var inputs = roster.querySelectorAll(".delta-input");

		inputs.forEach(function(input) {
			var val = parseFloat(input.value);
			if (!isNaN(val) && val !== 0) {
				deltas[input.dataset.id] = val;
			}
		});

		if (Object.keys(deltas).length === 0) return;

		session.send("submitTask", { deltas: deltas });

		inputs.forEach(function(input) { input.value = ""; });
		taskNumber++;
		taskLabel.innerText = "Task " + taskNumber;
	});

	revealButton.addEventListener("click", function() {
		session.send("play");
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
		connect(initialCode.toLowerCase());
	}
})();
