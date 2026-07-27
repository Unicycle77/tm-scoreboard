/*
 * Shared Firebase Realtime Database wrapper used by both index.html
 * (host/display) and control.html (join/control). Wraps a small
 * host()/join() API, matching the shape both pages register message
 * handlers against, so index.js/control.js don't need to know the
 * transport underneath. Uses plain HTTPS/WebSocket to Firebase's
 * servers — no peer-to-peer NAT/TURN traversal involved.
 */
(function() {
	var CODE_CHARS = "23456789abcdefghjkmnpqrstuvwxyz"; // no 0/o/1/i/l
	// 6 chars from this 31-char alphabet is ~888M possible codes — long
	// enough that guessing an active session's code isn't a realistic
	// untargeted attack (see README's Security notes).
	var CODE_LENGTH = 6;

	if (!window.TM_FIREBASE_CONFIG) {
		throw new Error("TM_FIREBASE_CONFIG is missing — copy js/firebase-config.example.js to js/firebase-config.js and fill in your Firebase project's config.");
	}

	firebase.initializeApp(window.TM_FIREBASE_CONFIG);
	var db = firebase.database();

	function randomCode() {
		var code = "";
		for (var i = 0; i < CODE_LENGTH; ++i) {
			code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
		}
		return code;
	}

	function makeDispatcher() {
		var handlers = {};
		return {
			on: function(type, fn) {
				handlers[type] = fn;
			},
			dispatch: function(type, payload) {
				if (handlers[type]) handlers[type](payload);
			}
		};
	}

	// Collisions are only expected to ever require a single retry (CODE_LENGTH
	// chars from a 31-char alphabet is ~888M codes at length 6), but this
	// bounds it in case something else is wrong so a bug can't retry forever.
	var MAX_START_ATTEMPTS = 5;

	// Display/host side: owns a session at /sessions/{code}, accepts
	// actions pushed by any number of control clients. Can switch to a
	// different (possibly previously-used) code via resume() or startNew().
	// If initialCode is given, boots by resuming that session instead of
	// starting a fresh one (falling back to a fresh one if it's gone).
	function host(callbacks, initialCode) {
		callbacks = callbacks || {};
		var dispatcher = makeDispatcher();
		var sessionRef = null;
		var actionsRef = null;

		function attachListeners() {
			sessionRef.child("presence").on("value", function(snap) {
				if (callbacks.onStatus) callbacks.onStatus(snap.numChildren());
			});

			actionsRef.on("child_added", function(snap) {
				var msg = snap.val();
				actionsRef.child(snap.key).remove();
				if (msg && msg.type) dispatcher.dispatch(msg.type, msg.payload);
			});
		}

		function detachListeners() {
			if (sessionRef) sessionRef.child("presence").off();
			if (actionsRef) actionsRef.off();
		}

		// Creates a new session at a random code, retrying on the rare
		// chance that code is already taken — a plain .set() would instead
		// silently overwrite (and destroy) whatever session was already
		// there.
		function startNew(attempt) {
			attempt = attempt || 1;
			var targetRef = db.ref("sessions/" + randomCode());

			targetRef.transaction(function(current) {
				if (current !== null) return; // abort: code already taken
				return { createdAt: Date.now() };
			}).then(function(result) {
				if (!result.committed) {
					if (attempt < MAX_START_ATTEMPTS) {
						startNew(attempt + 1);
					} else if (callbacks.onError) {
						callbacks.onError({ type: "code-collision" });
					}
					return;
				}

				detachListeners();
				sessionRef = targetRef;
				actionsRef = sessionRef.child("actions");
				attachListeners();

				if (callbacks.onCode) callbacks.onCode(sessionRef.key);
			}).catch(function(err) {
				if (callbacks.onError) callbacks.onError(err);
			});
		}

		// Deletes a session outright — only safe to call for a session
		// that's confirmed to have never been customized (see index.js's
		// isDefaultState), since this bypasses the "old game stays
		// resumable" guarantee every other code path preserves.
		function discard(code) {
			db.ref("sessions/" + code.toLowerCase()).remove();
		}

		// Switches the active session to a previously-used code, handing
		// back its last known state (or an error if that code has none).
		function resume(code, onResume, onResumeError) {
			code = code.toLowerCase();
			var targetRef = db.ref("sessions/" + code);

			targetRef.child("broadcast").once("value").then(function(snap) {
				if (!snap.exists()) {
					var err = { type: "session-not-found" };
					if (onResumeError) onResumeError(err); else if (callbacks.onError) callbacks.onError(err);
					return;
				}

				detachListeners();
				sessionRef = targetRef;
				actionsRef = sessionRef.child("actions");
				attachListeners();

				if (callbacks.onCode) callbacks.onCode(code);
				if (onResume) onResume(snap.val().payload);
			}).catch(function(err) {
				if (onResumeError) onResumeError(err); else if (callbacks.onError) callbacks.onError(err);
			});
		}

		if (initialCode) {
			resume(initialCode, function(payload) {
				if (callbacks.onResume) callbacks.onResume(payload);
			}, function(err) {
				if (callbacks.onResumeFailed) callbacks.onResumeFailed(err);
				startNew();
			});
		} else {
			startNew();
		}

		return {
			on: dispatcher.on,
			broadcast: function(type, payload) {
				if (!sessionRef) return;
				sessionRef.child("broadcast").set({ type: type, payload: payload === undefined ? null : payload });
			},
			resume: resume,
			startNew: startNew,
			discard: discard
		};
	}

	// Control side: joins an existing session by code.
	function join(code, callbacks) {
		callbacks = callbacks || {};
		code = code.toLowerCase();
		var dispatcher = makeDispatcher();
		var sessionRef = db.ref("sessions/" + code);
		var actionsRef = sessionRef.child("actions");
		var presenceRef = null;

		function broadcastListener(snap) {
			var msg = snap.val();
			if (msg && msg.type) dispatcher.dispatch(msg.type, msg.payload);
		}

		function connectedListener(snap) {
			if (snap.val() === false && presenceRef) {
				if (callbacks.onDisconnected) callbacks.onDisconnected();
			}
		}

		function start() {
			sessionRef.once("value").then(function(snap) {
				if (!snap.exists()) {
					if (callbacks.onError) callbacks.onError({ type: "session-not-found" });
					return;
				}

				presenceRef = sessionRef.child("presence").push();
				presenceRef.set(true);
				presenceRef.onDisconnect().remove();

				sessionRef.child("broadcast").on("value", broadcastListener);

				if (callbacks.onOpen) callbacks.onOpen();
			}).catch(function(err) {
				if (callbacks.onError) callbacks.onError(err);
			});
		}

		db.ref(".info/connected").on("value", connectedListener);

		start();

		return {
			on: dispatcher.on,
			send: function(type, payload) {
				actionsRef.push({ type: type, payload: payload === undefined ? null : payload });
			},
			reconnect: function() {
				start();
			},
			leave: function() {
				db.ref(".info/connected").off("value", connectedListener);
				sessionRef.child("broadcast").off("value", broadcastListener);

				if (presenceRef) {
					presenceRef.onDisconnect().cancel();
					presenceRef.remove();
					presenceRef = null;
				}
			}
		};
	}

	// Permanently deletes a session's data, independent of any active
	// host()/join() connection — used by history.html to let the user
	// remove a past game outright (not just delist it from local history).
	// Returns the underlying Firebase promise so callers can confirm
	// completion before updating their own UI/storage.
	function deleteSession(code) {
		return db.ref("sessions/" + code.toLowerCase()).remove();
	}

	window.TMSync = { host: host, join: join, deleteSession: deleteSession };
})();
