// Run explicitly against a local Worker or a newly deployed test table.
const base = new URL(Deno.args.find((arg) => !arg.startsWith("--")) ?? "http://127.0.0.1:8787");
const origin = "http://127.0.0.1:5500";
const headers = { Origin: origin };

function assert(condition, message) {
	if (!condition) {
		throw new Error(message);
	}
}

function connect(path, firstMessage, sockets) {
	const url = new URL(path, base);
	url.protocol = base.protocol === "https:" ? "wss:" : "ws:";
	const socket = new WebSocket(url, { headers });
	sockets.push(socket);
	const reader = new ReadableStream({
		start(controller) {
			if (firstMessage) {
				socket.onopen = () => socket.send(JSON.stringify(firstMessage));
			}
			socket.onmessage = ({ data }) => controller.enqueue(data === "pong" ? { type: "pong" } : JSON.parse(data));
			socket.onerror = (event) => console.warn("WebSocket connection failed", event.message);
			socket.onclose = ({ code }) => {
				controller.enqueue({ type: "close", code });
				controller.close();
			};
		},
	}).getReader();

	return {
		socket,
		send: (data) => socket.send(JSON.stringify(data)),
		async next(type, expected = {}, timeoutMs = 5000) {
			let timeout;
			try {
				const { value } = await Promise.race([
					reader.read(),
					new Promise((_, reject) => {
						timeout = setTimeout(() => reject(new Error(`Timed out waiting for ${type}`)), timeoutMs);
					}),
				]);
				assert(value?.type === type, `Expected ${type}, got ${value?.type} ${value?.code ?? ""}`);
				for (const [key, field] of Object.entries(expected)) {
					assert(JSON.stringify(value[key]) === JSON.stringify(field), `Unexpected ${type}.${key}`);
				}
				return value;
			} finally {
				clearTimeout(timeout);
			}
		},
	};
}

async function closeSockets(sockets) {
	const active = sockets.filter((socket) => socket.readyState !== WebSocket.CLOSED);
	await Promise.all(active.map((socket) =>
		new Promise((resolve) => {
			socket.addEventListener("close", resolve, { once: true });
			socket.close();
		})
	));
}

async function startTable(sockets, names, watching = false) {
	const host = connect("/new", { type: "create", name: "Host" }, sockets);
	const { tableId, hostToken } = await host.next("created");
	let room = await host.next("lobby");
	if (watching) {
		host.send({ type: "configure", watching });
		room = await host.next("lobby", { watching });
	}
	const guests = [];
	for (const name of names) {
		const guest = connect(`/${tableId}`, { type: "join", name }, sockets);
		const { token } = await guest.next("ready", { role: "player" });
		guests.push({ ...guest, token });
		room = await host.next("lobby");
		for (const player of guests) {
			await player.next("lobby", room);
		}
	}
	host.send({ type: "start", revision: room.revision });
	await host.next("started");
	const { online } = await host.next("presence");
	const indexes = names.map((_, i) => watching ? i : i + 1);
	assert(online.sort().join() === indexes.join(), "Missing online seat");
	return { host, tableId, hostToken, guests };
}

Deno.test("Health, origins and WebSocket-only routes", async () => {
	const routes = [
		["/health", headers, 200],
		["/health", {}, 403],
		["/new", { Origin: "https://example.org" }, 403],
		["/new", headers, 400],
		["/100000", headers, 400],
		["/999999", headers, 400],
		["/00000000-0000-4000-8000-000000000001", headers, 404],
		["/012345", headers, 404],
		["/12345", headers, 404],
		["/1234567", headers, 404],
		["/12345a", headers, 404],
		["/state", headers, 404],
		["/action", headers, 404],
	];
	for (const [path, requestHeaders, status] of routes) {
		const response = await fetch(new URL(path, base), { headers: requestHeaders });
		const body = await response.text();
		assert(response.status === status, `Unexpected status for ${path}: ${response.status}`);
		if (status === 200) {
			assert(JSON.parse(body).ok === true, "Health check failed");
		}
	}
});

Deno.test("Private snapshots, action delivery and reconnects", async () => {
	const sockets = [];
	try {
		const invalid = connect("/new", { type: "create", seats: [0, 1] }, sockets);
		await invalid.next("close", { code: 4000 });
		const { host, tableId, hostToken, guests } = await startTable(sockets, ["Alice", "Bob"], true);
		const [alice, bob] = guests;
		assert(typeof tableId === "string" && /^[1-9]\d{5}$/.test(tableId), "Expected a six-digit table ID");
		assert(new Set([hostToken, alice.token, bob.token]).size === 3, "Credentials must be distinct");
		const join = (token) => connect(`/${tableId}`, { type: "join", token }, sockets);
		await join("unknown").next("close", { code: 4000 });

		const turn = { seatIndex: 0, turnToken: "first", needToCall: 20 };
		const state = {
			type: "state",
			revision: 1,
			table: {
				activeSeatIndex: 0,
				pot: 30,
				playersPublic: [{ seatIndex: 0, holeCards: ["AS", "KS"] }, { seatIndex: 1 }],
				deck: ["secret"],
				pendingAction: turn,
			},
			seats: [{ seatIndex: 0, holeCards: ["AS", "KS"] }, { seatIndex: 1, holeCards: ["2H", "3H"] }],
			turn,
		};
		bob.send(state);
		await bob.next("error", { code: "forbidden" });
		host.send(state);
		const first = await alice.next("state", { seat: state.seats[0], turn });
		const second = await bob.next("state", { seat: state.seats[1], turn: null });
		for (const [view, hidden] of [[first, ["2H", "3H"]], [second, ["AS", "KS", "first"]]]) {
			for (const secret of [...hidden, hostToken, alice.token, bob.token, "secret"]) {
				assert(!JSON.stringify(view).includes(secret), "Leaked private state");
			}
		}
		host.send(state);
		await host.next("error", { code: "stale-state" });

		const action = { type: "action", id: "one", turnToken: "first", action: "call" };
		bob.send({ ...action, seatIndex: 0 });
		await bob.next("error", { code: "stale-turn" });
		alice.send({ ...action, action: "raise", amount: -1 });
		await alice.next("error", { code: "invalid-action" });
		alice.send({ ...action, seatIndex: 1 });
		await host.next("action", { seatIndex: 0, id: "one", action: "call" });
		await alice.next("receipt", { status: "pending" });
		alice.send(action);
		await alice.next("receipt", { status: "pending" });
		alice.send({ ...action, id: "two" });
		await alice.next("error", { code: "action-pending" });
		host.send({ ...state, revision: 2, result: { id: "one", turnToken: "first", accepted: true } });
		await host.next("error", { code: "invalid-result" });

		host.socket.close();
		await alice.next("presence", { hostOnline: false });
		await bob.next("presence", { hostOnline: false });
		const resumed = join(hostToken);
		const ready = await resumed.next("ready", { role: "host", revision: 1 });
		assert(ready.pending.id === "one", "Missing unresolved action");
		await alice.next("presence", { hostOnline: true });
		await bob.next("presence", { hostOnline: true });
		const nextState = {
			...state,
			revision: 2,
			table: { ...state.table, activeSeatIndex: 1 },
			turn: { seatIndex: 1, turnToken: "second" },
		};
		resumed.send({ ...nextState, result: { id: "one", turnToken: "first", accepted: true } });
		const receipt = { id: "one", turnToken: "first", status: "accepted" };
		await alice.next("state", { revision: 2, receipt, turn: null });
		await bob.next("state", { revision: 2, receipt: null, turn: nextState.turn });
		alice.send(action);
		await alice.next("receipt", receipt);
		alice.send({ ...action, id: "late" });
		await alice.next("error", { code: "stale-turn" });

		const replacement = join(alice.token);
		await alice.next("close", { code: 4001 });
		await replacement.next("ready", { seatIndex: 0 });
		await replacement.next("state", { revision: 2, receipt, seat: state.seats[0] });
		await resumed.next("presence");
		bob.send({ ...action, id: "raise", turnToken: "second", action: "raise", amount: 100 });
		await resumed.next("action", { id: "raise", seatIndex: 1, amount: 100 });
		await bob.next("receipt", { status: "pending" });
		resumed.send({
			...nextState,
			revision: 3,
			turn: { seatIndex: 1, turnToken: "retry" },
			result: { id: "raise", turnToken: "second", accepted: false },
		});
		await bob.next("state", { receipt: { id: "raise", turnToken: "second", status: "rejected" } });
		await replacement.next("state", { revision: 3 });
		replacement.socket.send("ping");
		await replacement.next("pong");
		replacement.socket.close();
		await resumed.next("presence", { online: [1] });
		bob.send({ type: "end" });
		await bob.next("error", { code: "forbidden" });
		resumed.send({ type: "end" });
		await bob.next("close", { code: 4000 });
		await resumed.next("close", { code: 4000 });
	} finally {
		await closeSockets(sockets);
	}
});

Deno.test("Independent tables, offline host and stale actions", async () => {
	const sockets = [];
	try {
		const { host, tableId, hostToken, guests } = await startTable(sockets, ["Alice"]);
		const other = await startTable(sockets, ["Bob"]);
		assert(other.tableId !== tableId, "Reused table ID");
		const join = (token) => connect(`/${tableId}`, { type: "join", token }, sockets);
		await join(other.hostToken).next("close", { code: 4000 });
		await join(other.guests[0].token).next("close", { code: 4000 });
		other.host.send({ type: "end" });
		await other.host.next("close", { code: 4000 });

		const [player] = guests;
		const state = {
			type: "state",
			revision: 1,
			table: { activeSeatIndex: 1, playersPublic: [{ seatIndex: 1 }, { seatIndex: 2 }] },
			seats: [{ seatIndex: 1, holeCards: ["AD", "KC"] }],
			turn: { seatIndex: 1, turnToken: "first" },
		};
		host.send({ ...state, seats: [{ seatIndex: 5 }] });
		await host.next("error", { code: "invalid-state" });
		host.send({ ...state, turn: { seatIndex: 2, turnToken: "wrong" } });
		await host.next("error", { code: "invalid-turn" });
		host.send(state);
		await player.next("state", { revision: 1 });
		host.socket.close();
		await player.next("presence", { hostOnline: false });
		const action = { type: "action", id: "fold", action: "fold", turnToken: "first" };
		player.send(action);
		await player.next("error", { code: "host-offline" });
		const resumed = join(hostToken);
		await resumed.next("ready", { revision: 1, pending: null });
		await player.next("presence", { hostOnline: true });
		player.send(action);
		await resumed.next("action", { id: "fold" });
		await player.next("receipt", { status: "pending" });
		resumed.send({ ...state, revision: 2 });
		const pending = { id: "fold", turnToken: "first", status: "pending" };
		await player.next("state", { receipt: pending });
		resumed.send({ ...state, revision: 3, turn: null, seats: [] });
		await player.next("state", { receipt: { ...pending, status: "rejected" }, seat: null, turn: null });
		resumed.send({ type: "end" });
		await resumed.next("close", { code: 4000 });
	} finally {
		await closeSockets(sockets);
	}
});

Deno.test("Lobby, private seats, spectators and late joins", async () => {
	const sockets = [];
	try {
		const host = connect("/new", { type: "create", name: "Alice" }, sockets);
		const { tableId, hostToken } = await host.next("created", { seats: undefined });
		const join = (options) => connect(`/${tableId}`, { type: "join", ...options }, sockets);
		const initial = await host.next("lobby", { names: ["Alice"], bots: 5 });
		await join({ name: " alice " }).next("close", { code: 4000 });
		const bob = join({ name: "Bob" });
		const { token } = await bob.next("ready", { role: "player" });
		assert(token && token !== hostToken, "Missing private guest credential");
		await host.next("lobby", { names: ["Alice", "Bob"], bots: 4 });
		const watcher = join({ watching: true });
		await watcher.next("ready", { role: "spectator" });
		const room = await host.next("lobby", { spectators: 1, bots: 4 });
		await watcher.next("lobby", room);
		assert(
			![token, hostToken].some((secret) => JSON.stringify(room).includes(secret)),
			"Public lobby leaked tokens",
		);
		host.send({ type: "start", revision: initial.revision });
		await host.next("error", { code: "lobby-changed" });
		watcher.send({ type: "start", revision: room.revision });
		await watcher.next("error", { code: "forbidden" });
		host.send({ type: "configure", step: -1 });
		const updated = await host.next("lobby", { bots: 3 });
		await watcher.next("lobby", updated);
		await bob.next("lobby", { bots: 4 });
		await bob.next("lobby", room);
		await bob.next("lobby", updated);
		host.send({ type: "start", revision: updated.revision });
		await host.next("started", { lineup: { names: ["Alice", "Bob"], watching: false, bots: 3 } });
		await host.next("presence", { online: [1] });
		await join({ name: "Carol" }).next("close", { code: 4000 });
		const seat = { seatIndex: 1, holeCards: ["AD", "KC"] };
		const turn = { seatIndex: 1, turnToken: "private-turn" };
		host.send({
			type: "state",
			revision: 1,
			table: { activeSeatIndex: 1, playersPublic: [{ seatIndex: 0 }, { seatIndex: 1 }] },
			seats: [seat],
			turn,
		});
		await bob.next("state", { seat, turn });
		const publicView = await watcher.next("state", { seat: null, turn: null, receipt: null });
		assert(!JSON.stringify(publicView).includes("private-turn"), "Spectator received the turn");
		watcher.send({ type: "action", action: "fold", id: "move", turnToken: turn.turnToken });
		await watcher.next("error", { code: "forbidden" });
		const late = join({ watching: true });
		await late.next("ready", { role: "spectator" });
		await late.next("state", publicView);
		const resumed = join({ token });
		await resumed.next("ready", { seatIndex: 1 });
		await resumed.next("state", { seat, turn });
		await bob.next("close", { code: 4001 });
		host.send({ type: "end" });
		await watcher.next("close", { code: 4000 });
	} finally {
		await closeSockets(sockets);
	}
});

Deno.test("A watching host frees a seat and only connected players start", async () => {
	const sockets = [];
	try {
		const host = connect("/new", { type: "create", name: "Tablet" }, sockets);
		const { tableId } = await host.next("created");
		await host.next("lobby");
		host.send({ type: "configure", watching: true });
		await host.next("lobby", { names: [], bots: 6, spectators: 1 });
		const guests = [];
		for (let i = 0; i < 6; i++) {
			const guest = connect(`/${tableId}`, { type: "join", name: `Player ${i}` }, sockets);
			guests.push(guest);
			await guest.next("ready");
			await host.next("lobby", { bots: 5 - i });
		}
		const extra = connect(`/${tableId}`, { type: "join", name: "Extra" }, sockets);
		await extra.next("close", { code: 4000 });
		host.send({ type: "configure", watching: false });
		await host.next("error", { code: "table-full" });
		guests[0].socket.close();
		await host.next("lobby", { bots: 1 });
		host.send({ type: "configure", step: -1 });
		await host.next("lobby", { bots: 0 });
		for (const guest of guests.slice(1, 5)) {
			guest.socket.close();
			await host.next("lobby", { bots: 0 });
		}
		host.send({ type: "configure", step: -1 });
		const last = await host.next("lobby", { names: ["Player 5"], bots: 0 });
		host.send({ type: "start", revision: last.revision });
		await host.next("error", { code: "too-few-players" });
		host.send({ type: "configure", step: 1 });
		const ready = await host.next("lobby", { bots: 1 });
		host.send({ type: "start", revision: ready.revision });
		await host.next("started", { lineup: { names: ["Player 5"], watching: true, bots: 1 } });
		await host.next("presence", { online: [0] });
		host.send({ type: "end" });
		await host.next("close", { code: 4000 });
	} finally {
		await closeSockets(sockets);
	}
});

if (Deno.args.includes("--idle")) {
	Deno.test("Idle sockets survive the deadline for unauthenticated connections", async () => {
		const sockets = [];
		try {
			const { host, tableId, guests } = await startTable(sockets, ["Alice"]);
			const [player] = guests;
			const idle = connect(`/${tableId}`, null, sockets);
			await idle.next("close", { code: 4000 }, 75000);
			player.socket.send("ping");
			await player.next("pong");
			player.socket.close();
			await host.next("presence", { online: [] });
			host.send({ type: "end" });
			await host.next("close", { code: 4000 });
		} finally {
			await closeSockets(sockets);
		}
	});
}
