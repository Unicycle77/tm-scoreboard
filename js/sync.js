/*
 * Shared Firebase Realtime Database wrapper used by both index.html
 * (host/display) and control.html (join/control). Wraps a small
 * host()/join() API, matching the shape both pages register message
 * handlers against, so index.js/control.js don't need to know the
 * transport underneath. Uses plain HTTPS/WebSocket to Firebase's
 * servers — no peer-to-peer NAT/TURN traversal involved.
 */
(function() {
	var CODE_PREFIX = "tms-";
	var CODE_CHARS = "23456789abcdefghjkmnpqrstuvwxyz"; // no 0/o/1/i/l

	var firebaseConfig = {
		apiKey: "YOUR_FIREBASE_API_KEY_HERE",
		authDomain: "taskmaster-scoreboard-8d913.firebaseapp.com",
		databaseURL: "https://taskmaster-scoreboard-8d913-default-rtdb.firebaseio.com",
		projectId: "taskmaster-scoreboard-8d913"
	};

	firebase.initializeApp(firebaseConfig);
	var db = firebase.database();

	function randomCode() {
		var code = "";
		for (var i = 0; i < 4; ++i) {
			code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
		}
		return CODE_PREFIX + code;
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

	// Display/host side: owns a session at /sessions/{code}, accepts
	// actions pushed by any number of control clients. Can switch to a
	// different (possibly previously-used) code via resume().
	function host(callbacks) {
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

		function startNew() {
			var code = randomCode();
			sessionRef = db.ref("sessions/" + code);
			actionsRef = sessionRef.child("actions");

			sessionRef.set({ createdAt: firebase.database.ServerValue.TIMESTAMP }).then(function() {
				attachListeners();
				if (callbacks.onCode) callbacks.onCode(code);
			}).catch(function(err) {
				if (callbacks.onError) callbacks.onError(err);
			});
		}

		// Switches the active session to a previously-used code, handing
		// back its last known state (or an error if that code has none).
		function resume(code, onResume, onResumeError) {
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

		startNew();

		return {
			on: dispatcher.on,
			broadcast: function(type, payload) {
				if (!sessionRef) return;
				sessionRef.child("broadcast").set({ type: type, payload: payload === undefined ? null : payload });
			},
			resume: resume
		};
	}

	// Control side: joins an existing session by code.
	function join(code, callbacks) {
		callbacks = callbacks || {};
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

	window.TMSync = { host: host, join: join };
})();
