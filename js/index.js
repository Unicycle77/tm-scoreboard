/*
 * Yes, this code isn't great, but it's small and works even in IE10.
 * I wasn't configuring babel/webpack for a one off fun project.
 */

(function() {
	var LAST_CODE_KEY = "tm-scoreboard-last-code";

	// A per-device record of games this display has hosted or resumed, for
	// history.html's list — never synced anywhere, just localStorage. Kept
	// in sync with the actual session lifecycle: touched on every broadcast
	// (so the player-name snapshot stays current) and pruned whenever a
	// code is confirmed gone (discarded via New Game, or a resume attempt
	// that came back session-not-found).
	var GAME_HISTORY_KEY = "tm-scoreboard-game-history";

	function loadGameHistory() {
		try {
			return JSON.parse(localStorage.getItem(GAME_HISTORY_KEY)) || [];
		} catch (e) {
			return [];
		}
	}

	function saveGameHistory(games) {
		localStorage.setItem(GAME_HISTORY_KEY, JSON.stringify(games));
	}

	function touchGameHistory(code, playerNames) {
		if (!code) return;

		var games = loadGameHistory();
		var entry = games.filter(function(g) { return g.code === code; })[0];

		if (!entry) {
			entry = { code: code, startedAt: Date.now(), playerNames: [] };
			games.push(entry);
		}

		entry.playerNames = playerNames;
		saveGameHistory(games);
	}

	function removeFromGameHistory(code) {
		if (!code) return;
		saveGameHistory(loadGameHistory().filter(function(g) { return g.code !== code; }));
	}

	// A code clicked from history.html arrives as ?code=; it takes priority
	// over the last-active-game memory below since it's an explicit choice.
	// Consumed and stripped immediately so a later refresh (e.g. after
	// starting a different game) doesn't re-resume this one from a stale URL.
	var urlCode = new URLSearchParams(location.search).get("code");
	if (urlCode) history.replaceState(null, "", location.pathname);

	var initialCode = urlCode || localStorage.getItem(LAST_CODE_KEY);

	var contestants = [];
	var tasks = [];

	var locked = false;
	var animating = false;
	var nextId = 1;
	var nextTaskId = 1;
	var sync = null;

	// Suppresses broadcasting local state to Firebase until we know what
	// that state should actually be — either a freshly-seeded game, or one
	// resumed from initialCode. Otherwise a control device connecting
	// during that window could see a blank/placeholder state overwrite
	// the real one it's about to receive. Also guards New Game's switch to
	// a fresh session: local state resets synchronously, but sessionRef
	// doesn't move to the new session until startNew()'s write commits —
	// any presence/status event in that gap (e.g. a control device
	// disconnecting) would otherwise broadcast the already-blanked local
	// state into the OLD, still-current session, wiping it.
	var booted = !initialCode;

	// Set right before calling sync.startNew() from the New Game flow;
	// tells the next onCode firing that it's this transition completing,
	// so it can safely re-enable broadcasting and push the fresh state.
	var awaitingFreshBroadcast = false;

	var main = document.querySelector("main");
	var fileInput = document.querySelector("#file-input");
	var playButton = document.querySelector("#play-button");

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

	function findContestant(id) {
		for (var i = 0; i < contestants.length; ++i) {
			if (contestants[i].id === id) return contestants[i];
		}
		return null;
	}

	function recomputeScores() {
		TMScoring.computeScores(contestants, tasks);
	}

	function broadcastState() {
		if (!sync) return;

		var contestantsPayload = contestants.map(function(c) {
			return { id: c.id, name: c.name, image: c.image };
		});

		sync.broadcast("state", {
			locked: locked,
			contestants: contestantsPayload,
			tasks: tasks
		});

		touchGameHistory(pairingCode, contestantsPayload.map(function(c) { return c.name || ""; }));
	}

	function addContestant(image) {
		var contestant = {};

		contestant.id = nextId++;
		contestant.name = "";
		contestant.image = !!image ? image : "./images/blank.jpg";
		contestant.score = 0;
		contestant.oldScore = 0;

		contestants.push(contestant);

		return contestants.length;
	}

	function removeContestant(id) {
		var idx = contestants.findIndex(function(c) { return c.id === id; });
		if (idx !== -1) contestants.splice(idx, 1);
	}

	function createContestantEl(con, pos) {
		var el = document.createElement("div");
		el.classList.add("contestant");

		var frameScaler = document.createElement("div");
		frameScaler.classList.add("frame-scaler");

		var frameContainer = document.createElement("div");
		frameContainer.classList.add("frame-container");
		frameContainer.style.webkitAnimationDelay = -pos * 1.25 + "s";
		frameContainer.style.animationDelay = -pos * 1.25 + "s";

		var fill = document.createElement("div");
		fill.classList.add("fill");
		fill.style.backgroundImage = "url(" + con.image + ")";

		var shadow = document.createElement("div");
		shadow.classList.add("shadow");

		var frame = document.createElement("img");
		frame.src = "./images/frame.png";
		frame.classList.add("frame");
		frame.removeAttribute("width");
		frame.removeAttribute("height");

		frame.addEventListener("click", function() {
			var cb = function(evt) {
				if (fileInput.files && fileInput.files[0]) {
					resizeImageFile(fileInput.files[0], 400, 0.7).then(function(dataUrl) {
						con.image = dataUrl;
						fill.style.backgroundImage = "url(" + con.image + ")";
						broadcastState();
					});
				}
				fileInput.removeEventListener("change", cb);
				fileInput.value = "";
			};

			fileInput.addEventListener("change", cb);
			fileInput.click();
		});

		var exit = document.createElement("button");
		exit.classList.add("exit-button");
		exit.innerText = "X";
		exit.addEventListener("click", function() {
			if (!confirm("Remove this player? This can't be undone.")) return;

			removeContestant(con.id);
			refreshContestants();
			resize();
			broadcastState();
		});

		fill.appendChild(shadow);
		frameContainer.appendChild(fill);
		frameContainer.appendChild(frame);

		if (!locked) frameContainer.appendChild(exit);

		frameScaler.appendChild(frameContainer);

		var scoreContainer = document.createElement("div");
		scoreContainer.classList.add("score-container");

		var seal = document.createElement("img");
		seal.classList.add("seal");
		seal.src = "./images/seal.png";
		seal.removeAttribute("width");
		seal.removeAttribute("height");

		var score = document.createElement("h1");
		score.classList.add("score");
		score.innerText = con.oldScore;

		scoreContainer.appendChild(seal);
		scoreContainer.appendChild(score);

		var input = document.createElement("input");
		input.classList.add("score-edit");
		input.type = "number";

		scoreContainer.isOpen = false;
		scoreContainer.addEventListener("mouseup", function(evt) {
			scoreContainer.isOpen = !scoreContainer.isOpen;

			if(scoreContainer.isOpen) {
				scoreContainer.appendChild(input);
				input.value = con.score;
				input.focus();
				input.select();
			} else {
				scoreContainer.removeChild(input);
			}
		});

		var exit = function() {
			scoreContainer.isOpen = false;
			scoreContainer.removeChild(input);

			var score = !!input.value ? parseFloat(input.value) : 0;

			if (con.score != score) {
				var delta = {};
				delta[con.id] = score - con.score;

				var result = TMScoring.applySaveTask(tasks, nextTaskId, { id: null, name: "Manual Adjustment", scores: delta });
				tasks = result.tasks;
				nextTaskId = result.nextTaskId;

				recomputeScores();
				showPlay();
				broadcastState();
			}
		};

		input.addEventListener("focusout", exit);
		input.addEventListener("onkeydown", function(evt) {
			if (evt.key === "Enter") {
				exit();
			}
		});

		input.addEventListener("mouseup", function(evt) {
			evt.stopPropagation();
			evt.stopImmediatePropagation();
		});
		
		el.appendChild(frameScaler);
		el.appendChild(scoreContainer);

		return el;
	}

	function transformContestants() {

		contestants.sort(function(first, second) {
			if (first.score < second.score) {
				return -1;
			} else if (first.score > second.score) {
				return 1;
			} else {
				return 0;
			}
		});

		
		var maxScore = contestants[contestants.length - 1].score;
		var maxCount = 1;

		for (var i = contestants.length - 1; i > 0; --i) {
			var con = contestants[i-1];
			if (con.score == maxScore) {
				++maxCount;
			}
		}

		for (var i = 0, l = contestants.length; i < l; ++i) {
			var con = contestants[i];

			con.el.style.msTransform = "translateX(" + (275 * i + 30) + "px)";
			con.el.style.transform = "translateX(" + (275 * i + 30) + "px)";

			if (con.score == maxScore) {
				if (maxCount > 2) {
					con.el.children[0].classList.remove("larger");
					con.el.children[0].classList.add("large");
				} else {
					con.el.children[0].classList.remove("large");
					con.el.children[0].classList.add("larger");
				}
			} else {
				con.el.children[0].classList.remove("large");
				con.el.children[0].classList.remove("larger");
			}
		}
	}
	
	function createAdd(len) {
		var res = document.createElement("button");

		res.innerText = "+";

		res.classList.add("add-button")

		res.style.msTransform = "translateX(" + (275 * len + 30) + "px)";
		res.style.transform = "translateX(" + (275 * len + 30) + "px)";

		res.addEventListener("click", function() {
			addContestant();
			refreshContestants();
			resize();
			broadcastState();
		});

		return res;
	}

	function refreshContestants() {
		main.innerHTML = "";

		for (var i = contestants.length; i > 0; --i) {
			var con = contestants[i-1];

			var cEl = createContestantEl(con, i);
			con.el = cEl;
		}

		if (contestants.length > 0) transformContestants();
		
		for (var i = contestants.length; i > 0; --i) {
			var con = contestants[i-1];
			main.appendChild(con.el);
		}

		if (!locked) {
			main.appendChild(createAdd(contestants.length));
		}
	}

	function ease(t, a, b) {
		var eased = t < .5 ? 2 * t * t : -1 + (4 - 2 * t) * t;
		return (b - a) * eased + a;
	}

	function showPlay() {
		playButton.style.display = "block";
	}

	function play() {
		if (animating) return;
		animating = true;

		playButton.style.display = "none";

		if (!locked) {
			locked = true;

			document.body.classList.add("locked");

			resize();
			broadcastState();
		}

		setTimeout(function() {
			var start = 0;
			var loop = function(dt) {
				if (start == 0) {
					start = dt;
				}
	
				for (var i = 0, l = contestants.length; i < l; ++i) {
					var con = contestants[i];
	
					var startRemainder = con.oldScore - Math.floor(con.oldScore);
					var endRemainder = con.score - Math.floor(con.score);
	
					var scoreEl = con.el.querySelector(".score");
	
					var score = Math.round(ease(Math.min((dt - start) / 2000, 1), Math.floor(con.oldScore), Math.floor(con.score)));
	
					if (dt - start < 1000) {
						score += startRemainder;
					} else {
						score += endRemainder;
					}
	
					scoreEl.innerText = score;
				}
	
				if (dt - start < 2000) {
					window.requestAnimationFrame(loop);
				} else {
					for (var i = 0, l = contestants.length; i < l; ++i) {
						var con = contestants[i];
						con.oldScore = con.score;
					}

					animating = false;
				}
			};

			window.requestAnimationFrame(loop);
			transformContestants();
		}, 1000);
	}

	playButton.addEventListener("mouseup", play);

	// Skipped when a previous game is about to be resumed (initialCode set
	// below) — otherwise these placeholder contestants flash on screen
	// before the resumed game's real roster replaces them. See onResume /
	// onResumeFailed for the resumed/fallback equivalents of this seeding.
	if (!initialCode) {
		for (var i = 0; i < 5; ++i)
			addContestant();

		refreshContestants();
	}

	function resize(rep) {
		var w = window.innerWidth;
		var h = window.innerHeight;

		var wm = 1400 * ((contestants.length + (locked ? 0 : 0.25)) / 5);

		var m = Math.min(w / wm, h / 1080);

		main.style.msTransform = "scale(" + m + ")";
		main.style.transform = "scale(" + m + ")";

		main.style.left = (w - wm * m) / 2 + "px";
	}

	window.addEventListener("resize", resize);
	resize();

	function getControlUrl(code) {
		var base = location.pathname.replace(/index\.html$/, "");
		return location.origin + base + "control.html?code=" + code;
	}

	var LAST_CODE_KEY = "tm-scoreboard-last-code";

	var pairingButtonZone = document.querySelector("#pairing-button-zone");
	var pairingButton = document.querySelector("#pairing-button");
	var pairingOverlay = document.querySelector("#pairing-overlay");
	var pairingCodeEl = document.querySelector("#pairing-code");
	var pairingQrEl = document.querySelector("#pairing-qr");
	var pairingCopyEl = document.querySelector("#pairing-copy");
	var pairingStatusEl = document.querySelector("#pairing-status");
	var newGameButton = document.querySelector("#new-game-button");
	var resumeForm = document.querySelector("#resume-form");
	var resumeCodeInput = document.querySelector("#resume-code-input");
	var resumeErrorEl = document.querySelector("#resume-error");

	var pairingCode = "";

	pairingButton.addEventListener("mouseup", function() {
		pairingOverlay.classList.toggle("invisible");
		pairingButtonZone.classList.toggle("open", !pairingOverlay.classList.contains("invisible"));
	});

	pairingCopyEl.addEventListener("mouseup", function(evt) {
		evt.stopPropagation();
		if (navigator.clipboard && pairingCode) {
			navigator.clipboard.writeText(getControlUrl(pairingCode));
		}
	});

	// Applies a resumed session's saved state to this page — used both when
	// silently reconnecting to the last game on load and when the user
	// resumes a game by code from the pairing overlay.
	function applyResumedState(payload) {
		contestants = (payload.contestants || []).map(function(c) {
			return { id: c.id, name: c.name || "", image: c.image, score: 0, oldScore: 0 };
		});
		tasks = payload.tasks || [];
		locked = !!payload.locked;

		nextId = contestants.reduce(function(max, c) { return Math.max(max, c.id + 1); }, 1);
		nextTaskId = tasks.reduce(function(max, t) { return Math.max(max, t.id + 1); }, 1);

		recomputeScores();
		contestants.forEach(function(c) { c.oldScore = c.score; });

		document.body.classList.toggle("locked", locked);

		booted = true;

		refreshContestants();
		resize();
		broadcastState();
	}

	// Only reached when booting with a remembered code that no longer
	// resolves to a real session (e.g. it was deleted) — seeds the same
	// placeholder roster a codeless first visit gets, since applyResumedState
	// never ran to replace it.
	function seedFreshGame() {
		removeFromGameHistory(initialCode);

		for (var i = 0; i < 5; ++i)
			addContestant();

		booted = true;

		refreshContestants();
		resize();
		broadcastState();
	}

	sync = TMSync.host({
		onCode: function(code) {
			pairingCode = code;
			pairingCodeEl.innerText = code;
			localStorage.setItem(LAST_CODE_KEY, code);

			var qr = qrcode(0, "M");
			qr.addData(getControlUrl(code));
			qr.make();
			pairingQrEl.innerHTML = qr.createSvgTag({ scalable: true });

			if (awaitingFreshBroadcast) {
				awaitingFreshBroadcast = false;
				booted = true;
				broadcastState();
			}
		},
		onResume: applyResumedState,
		onResumeFailed: seedFreshGame,
		onStatus: function(count) {
			pairingStatusEl.innerText = count === 0 ?
				"No device connected" :
				(count + " device" + (count === 1 ? "" : "s") + " connected");

			if (booted) broadcastState();
		},
		onError: function(err) {
			console.error("TMSync host error", err);
			pairingStatusEl.innerText = "Connection error" + ((err && (err.type || err.code)) ? " (" + (err.type || err.code) + ")" : "");
		}
	}, initialCode);

	// True if the current game has never been customized — still the
	// pristine roster/task-free shape either a fresh boot or a "New Game"
	// click leaves it in. Used to decide whether starting another game can
	// safely discard this one instead of leaving it around forever just to
	// honor a "still resumable" promise nothing would ever actually resume.
	function isDefaultState() {
		return !locked && tasks.length === 0 && contestants.every(function(c) {
			return !c.name && (c.score || 0) === 0;
		});
	}

	newGameButton.addEventListener("mouseup", function(evt) {
		evt.stopPropagation();

		var discarding = isDefaultState() && !!pairingCode;
		var message = discarding ?
			"Start a new game?" :
			"Start a new game? The current game (" + pairingCode.toUpperCase() + ") will still be resumable with its code.";
		if (!confirm(message)) return;

		// stop broadcasting local state until the new session is actually
		// current — otherwise a status/presence event in between (like a
		// control device disconnecting) would broadcast the reset below
		// into the OLD session, which sessionRef still points at until
		// startNew()'s write commits
		booted = false;

		if (discarding) {
			sync.discard(pairingCode);
			removeFromGameHistory(pairingCode);
		}

		contestants = [];
		tasks = [];
		locked = false;
		nextId = 1;
		nextTaskId = 1;

		document.body.classList.remove("locked");

		refreshContestants();
		resize();

		awaitingFreshBroadcast = true;
		sync.startNew();
	});

	resumeForm.addEventListener("submit", function(evt) {
		evt.preventDefault();
		evt.stopPropagation();

		var code = resumeCodeInput.value.trim();
		if (!code) return;

		resumeErrorEl.innerText = "";

		sync.resume(code, function(payload) {
			applyResumedState(payload);
			resumeCodeInput.value = "";
		}, function(err) {
			console.error("TMSync resume error", err);
			resumeErrorEl.innerText = "Couldn't find that game" + ((err && (err.type || err.code)) ? " (" + (err.type || err.code) + ")" : "") + ".";
			removeFromGameHistory(code);
		});
	});

	sync.on("addContestant", function() {
		addContestant();
		refreshContestants();
		resize();
		broadcastState();
	});

	sync.on("removeContestant", function(payload) {
		removeContestant(payload.id);
		refreshContestants();
		resize();
		broadcastState();
	});

	sync.on("renameContestant", function(payload) {
		var con = findContestant(payload.id);
		if (!con) return;
		con.name = payload.name;
		broadcastState();
	});

	sync.on("setImage", function(payload) {
		var con = findContestant(payload.id);
		if (!con) return;
		con.image = payload.image;
		con.el.querySelector(".fill").style.backgroundImage = "url(" + con.image + ")";
		broadcastState();
	});

	sync.on("saveTask", function(payload) {
		var result = TMScoring.applySaveTask(tasks, nextTaskId, payload);
		tasks = result.tasks;
		nextTaskId = result.nextTaskId;

		recomputeScores();
		showPlay();
		broadcastState();
	});

	sync.on("removeTask", function(payload) {
		var result = TMScoring.applyRemoveTask(tasks, payload.id);
		if (!result.removed) return;

		tasks = result.tasks;
		recomputeScores();
		showPlay();
		broadcastState();
	});

	sync.on("play", function() {
		play();
	});
})();