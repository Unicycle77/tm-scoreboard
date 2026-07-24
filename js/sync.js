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
	// actions pushed by any number of control clients.
	function host(callbacks) {
		callbacks = callbacks || {};
		var dispatcher = makeDispatcher();
		var code = randomCode();
		var sessionRef = db.ref("sessions/" + code);
		var actionsRef = sessionRef.child("actions");

		sessionRef.set({ createdAt: firebase.database.ServerValue.TIMESTAMP }).then(function() {
			if (callbacks.onCode) callbacks.onCode(code);
		}).catch(function(err) {
			if (callbacks.onError) callbacks.onError(err);
		});

		sessionRef.child("presence").on("value", function(snap) {
			if (callbacks.onStatus) callbacks.onStatus(snap.numChildren());
		});

		actionsRef.on("child_added", function(snap) {
			var msg = snap.val();
			actionsRef.child(snap.key).remove();
			if (msg && msg.type) dispatcher.dispatch(msg.type, msg.payload);
		});

		return {
			on: dispatcher.on,
			broadcast: function(type, payload) {
				sessionRef.child("broadcast").set({ type: type, payload: payload === undefined ? null : payload });
			}
		};
	}

	// Control side: joins an existing session by code.
	function join(code, callbacks) {
		callbacks = callbacks || {};
		var dispatcher = makeDispatcher();
		var sessionRef = db.ref("sessions/" + code);
		var actionsRef = sessionRef.child("actions");
		var presenceRef = null;

		function start() {
			sessionRef.once("value").then(function(snap) {
				if (!snap.exists()) {
					if (callbacks.onError) callbacks.onError({ type: "session-not-found" });
					return;
				}

				presenceRef = sessionRef.child("presence").push();
				presenceRef.set(true);
				presenceRef.onDisconnect().remove();

				sessionRef.child("broadcast").on("value", function(snap2) {
					var msg = snap2.val();
					if (msg && msg.type) dispatcher.dispatch(msg.type, msg.payload);
				});

				if (callbacks.onOpen) callbacks.onOpen();
			}).catch(function(err) {
				if (callbacks.onError) callbacks.onError(err);
			});
		}

		db.ref(".info/connected").on("value", function(snap) {
			if (snap.val() === false && presenceRef) {
				if (callbacks.onDisconnected) callbacks.onDisconnected();
			}
		});

		start();

		return {
			on: dispatcher.on,
			send: function(type, payload) {
				actionsRef.push({ type: type, payload: payload === undefined ? null : payload });
			},
			reconnect: function() {
				start();
			}
		};
	}

	window.TMSync = { host: host, join: join };
})();
