/*
 * Shared PeerJS wrapper used by both index.html (host/display) and
 * control.html (join/control). Wraps Peer/DataConnection setup behind a
 * small host()/join() API so both pages register message handlers the
 * same way. Uses PeerJS's free public cloud broker (default `new Peer()`
 * config) only for signaling; app data flows peer-to-peer once connected.
 */
(function() {
	var CODE_PREFIX = "tms-";
	var CODE_CHARS = "23456789abcdefghjkmnpqrstuvwxyz"; // no 0/o/1/i/l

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

	// Display/host side: owns a fixed-id Peer, accepts many inbound connections.
	function host(callbacks) {
		callbacks = callbacks || {};
		var dispatcher = makeDispatcher();
		var connections = [];
		var peer = null;

		function attachConnection(conn) {
			connections.push(conn);

			conn.on("data", function(msg) {
				if (msg && msg.type) dispatcher.dispatch(msg.type, msg.payload);
			});

			conn.on("open", function() {
				if (callbacks.onStatus) callbacks.onStatus(connections.length);
				if (callbacks.onConnection) callbacks.onConnection();
			});

			conn.on("close", function() {
				var idx = connections.indexOf(conn);
				if (idx !== -1) connections.splice(idx, 1);
				if (callbacks.onStatus) callbacks.onStatus(connections.length);
			});
		}

		function start() {
			var code = randomCode();
			peer = new Peer(code);

			peer.on("open", function() {
				if (callbacks.onCode) callbacks.onCode(code);
			});

			peer.on("connection", attachConnection);

			peer.on("error", function(err) {
				if (err && err.type === "unavailable-id") {
					peer.destroy();
					start();
					return;
				}
				if (callbacks.onError) callbacks.onError(err);
			});
		}

		start();

		return {
			on: dispatcher.on,
			broadcast: function(type, payload) {
				for (var i = 0; i < connections.length; ++i) {
					if (connections[i].open) connections[i].send({ type: type, payload: payload });
				}
			}
		};
	}

	// Control side: connects out to a host's fixed peer id.
	function join(code, callbacks) {
		callbacks = callbacks || {};
		var dispatcher = makeDispatcher();
		var peer = null;
		var conn = null;

		function start() {
			peer = new Peer();

			peer.on("open", function() {
				conn = peer.connect(code);

				conn.on("open", function() {
					if (callbacks.onOpen) callbacks.onOpen();
				});

				conn.on("data", function(msg) {
					if (msg && msg.type) dispatcher.dispatch(msg.type, msg.payload);
				});

				conn.on("close", function() {
					if (callbacks.onClose) callbacks.onClose();
				});

				conn.on("error", function(err) {
					if (callbacks.onError) callbacks.onError(err);
				});
			});

			peer.on("disconnected", function() {
				if (callbacks.onDisconnected) callbacks.onDisconnected();
			});

			peer.on("error", function(err) {
				if (callbacks.onError) callbacks.onError(err);
			});
		}

		start();

		return {
			on: dispatcher.on,
			send: function(type, payload) {
				if (conn && conn.open) conn.send({ type: type, payload: payload });
			},
			reconnect: function() {
				if (peer && !peer.destroyed) peer.destroy();
				start();
			}
		};
	}

	window.TMSync = { host: host, join: join };
})();
