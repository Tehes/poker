/* ==================================================================================================
WebSocket transport for the shared table and both player views
================================================================================================== */

const ENDPOINT = "wss://poker.tehes.workers.dev";
const HEARTBEAT_INTERVAL = 25000;
const RESPONSE_TIMEOUT = 12000;
const TABLE_ID = /^[1-9]\d{5}$/;

function connect({ session, onMessage, onDisconnect }) {
	let socket = null;
	let connected = false;
	let established = false;
	const lifecycle = new AbortController();
	const { signal } = lifecycle;
	let attempts = 0;
	let reconnectTimer;
	let heartbeat;
	let deadline;

	function disconnect() {
		clearTimeout(reconnectTimer);
		clearTimeout(deadline);
		clearInterval(heartbeat);
		connected = false;
		if (socket) {
			socket.onopen = null;
			socket.onmessage = null;
			socket.onclose = null;
			socket.close();
			socket = null;
		}
	}

	function close() {
		lifecycle.abort();
		disconnect();
	}

	function retry() {
		if (!established && !session.token) {
			close();
			onDisconnect(true, "Connection failed");
			return;
		}
		disconnect();
		onDisconnect(false);
		reconnectTimer = setTimeout(open, Math.min(1000 * 2 ** attempts++, 30000));
	}

	function ping() {
		if (connected && socket.readyState === WebSocket.OPEN) {
			socket.send("ping");
			clearTimeout(deadline);
			deadline = setTimeout(retry, RESPONSE_TIMEOUT);
		}
	}

	function open() {
		disconnect();
		socket = new WebSocket(`${ENDPOINT}/${session.tableId ?? "new"}`);
		deadline = setTimeout(retry, RESPONSE_TIMEOUT);
		socket.onopen = () => {
			const { tableId, token, name, watching } = session;
			const hello = tableId ? { type: "join", token, name, watching } : { type: "create", name };
			socket.send(JSON.stringify(hello));
		};
		socket.onmessage = ({ data }) => {
			if (data === "pong") {
				clearTimeout(deadline);
				return;
			}
			let message;
			try {
				message = JSON.parse(data);
			} catch (error) {
				console.warn("Invalid table message", error);
				retry();
				return;
			}
			if (message.type === "created" || message.type === "ready") {
				connected = true;
				established = true;
				attempts = 0;
				clearTimeout(deadline);
				heartbeat = setInterval(ping, HEARTBEAT_INTERVAL);
			}
			onMessage(message);
		};
		socket.onclose = ({ code, reason }) => {
			if (code === 4000 || code === 4001) {
				close();
				onDisconnect(true, reason);
				return;
			}
			retry();
		};
	}

	function wake() {
		if (!socket) {
			open();
		} else {
			ping();
		}
	}

	function send(message) {
		if (!connected || socket.readyState !== WebSocket.OPEN) {
			return false;
		}
		socket.send(JSON.stringify(message));
		return true;
	}

	globalThis.addEventListener("pagehide", () => {
		disconnect();
		onDisconnect(false);
	}, { signal });
	globalThis.addEventListener("pageshow", (event) => {
		if (event.persisted) {
			wake();
		}
	}, { signal });
	globalThis.addEventListener("online", wake, { signal });
	document.addEventListener("visibilitychange", () => {
		if (document.visibilityState === "visible") {
			wake();
		}
	}, { signal });
	open();
	return {
		get ready() {
			return connected;
		},
		send,
		close,
	};
}

/* --------------------------------------------------------------------------------------------------
The host keeps the game in memory and republishes its current view on reconnect.
--------------------------------------------------------------------------------------------------- */

export function createHostConnection({
	name,
	getView,
	onCreated,
	onLobby,
	onStarted,
	onPresence,
	onAction,
	onDisconnect,
	onError,
}) {
	const session = { name };
	let waiting = true;
	let revision = 0;
	let queued = false;
	let lastResult = null;
	let result = null;

	// Collect synchronous changes to the game and the decision about a remote action in one snapshot.
	function publish() {
		if (waiting || queued || !connection.ready) {
			return;
		}
		queued = true;
		queueMicrotask(() => {
			queued = false;
			if (!connection.ready) {
				return;
			}
			const message = { type: "state", revision: ++revision, ...getView() };
			if (result) {
				message.result = result;
			}
			connection.send(message);
			result = null;
		});
	}

	function resolveAction(action) {
		if (lastResult?.id === action.id && lastResult.turnToken === action.turnToken) {
			// The host applied this action before losing the connection to the Worker.
			result = lastResult;
		} else {
			const accepted = onAction(action);
			if (accepted !== null) {
				lastResult = { id: action.id, turnToken: action.turnToken, accepted };
				result = lastResult;
			}
		}
		publish();
	}

	function onMessage(message) {
		switch (message.type) {
			case "created":
				session.tableId = message.tableId;
				session.token = message.hostToken;
				delete session.name;
				onCreated(message.tableId);
				break;
			case "lobby":
				onLobby(message);
				break;
			case "started":
				waiting = false;
				onStarted(message.lineup);
				publish();
				break;
			case "ready":
				revision = message.revision;
				if (waiting && message.lineup) {
					waiting = false;
					onStarted(message.lineup);
				}
				onPresence(message.online);
				if (message.pending) {
					resolveAction(message.pending);
				} else {
					publish();
				}
				break;
			case "action":
				resolveAction(message);
				break;
			case "presence":
				onPresence(message.online);
				break;
			case "error":
				console.warn("Table update failed", message.code);
				onError?.(message.code);
				break;
		}
	}

	const connection = connect({
		session,
		onMessage,
		onDisconnect: (closed, reason) => {
			result = null;
			onPresence([]);
			onDisconnect?.(closed, reason);
		},
	});
	return { publish, send: connection.send, close: connection.close };
}

/* --------------------------------------------------------------------------------------------------
Seat links and player actions
--------------------------------------------------------------------------------------------------- */

export function createSeatUrl(page, tableId, token) {
	const url = new URL(page, globalThis.location.href);
	url.searchParams.set("tableId", tableId);
	url.hash = new URLSearchParams({ token }).toString();
	return url.href;
}

export function connectPlayer({ switchLink, ...options }) {
	const url = new URL(globalThis.location.href);
	const tableId = url.searchParams.get("tableId");
	const token = new URLSearchParams(url.hash.slice(1)).get("token") ?? history.state?.seatToken;
	if (url.hash) {
		// Keep reload and Back working without leaving the invitation in the address bar.
		url.hash = "";
		history.replaceState({ seatToken: token }, "", url);
	}
	if (!TABLE_ID.test(tableId) || !token) {
		return null;
	}
	switchLink.href = createSeatUrl(switchLink.href, tableId, token);
	return connectGuest({ session: { tableId, token }, ...options });
}

export function connectGuest({ session, onState, onDisconnect, onActionError, onLobby, onReady }) {
	let state = null;
	let hostOnline = false;
	let request = null;

	function canAct() {
		return hostOnline && !!state?.turn && !request && state.receipt?.status !== "pending";
	}

	function sendAction(turnToken, { action, amount }) {
		if (!canAct() || state.turn.turnToken !== turnToken) {
			return false;
		}
		const message = { type: "action", id: crypto.randomUUID(), turnToken, action, amount };
		if (!connection.send(message)) {
			return false;
		}
		request = message;
		return true;
	}

	function onMessage(message) {
		switch (message.type) {
			case "ready":
				if (message.token) {
					session.token = message.token;
				}
				onReady?.(session);
				hostOnline = message.hostOnline;
				break;
			case "lobby":
				hostOnline = message.hostOnline;
				onLobby(message);
				break;
			case "presence":
				hostOnline = message.hostOnline;
				if (!hostOnline && state) {
					onState(state, false);
					state = null;
				}
				break;
			case "state":
				if (!hostOnline) {
					// Wait for a fresh snapshot from the returning host before accepting input.
					onState(message, false);
					break;
				}
				if (request) {
					if (message.turn?.turnToken !== request.turnToken || message.receipt?.status === "pending") {
						request = null;
					} else if (!state) {
						// Retry an unconfirmed send only for the same turn, with the original ID.
						connection.send(request);
					}
				}
				state = message;
				onState(state, canAct());
				break;
			case "receipt":
				if (state && request?.id === message.id) {
					request = null;
					state.receipt = message;
				}
				break;
			case "error":
				console.warn("Player action failed", message.code);
				request = null;
				if (message.code === "host-offline") {
					hostOnline = false;
				}
				if (state) {
					onState(state, canAct());
				}
				onActionError?.();
				break;
		}
	}

	const connection = connect({
		session,
		onMessage,
		onDisconnect: (closed, reason) => {
			hostOnline = false;
			state = null;
			onDisconnect(closed, reason);
		},
	});
	return { sendAction, close: connection.close };
}
