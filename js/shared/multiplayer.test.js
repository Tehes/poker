import { connectPlayer, createHostConnection, createSeatUrl } from "./multiplayer.js";
import { buildSyncView } from "./syncViewModel.js";

function assertEquals(actual, expected) {
	if (JSON.stringify(actual) !== JSON.stringify(expected)) {
		throw new Error(`Expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
	}
}

const tableId = "123456";
const turn = { seatIndex: 2, turnToken: "first" };

Deno.test("the host publishes only human seats and keeps the turn out of the public table", () => {
	const players = [["AS", "KS"], ["5H", "4C"], ["7D", "2S"]].map((holeCards, seatIndex) => ({
		seatIndex,
		isBot: seatIndex === 1,
		visibleHoleCards: [false, false],
		holeCards,
	}));
	const view = buildSyncView({
		currentPhaseIndex: 0,
		activeSeatIndex: 2,
		players,
		pendingAction: turn,
	});
	assertEquals(view.turn, turn);
	assertEquals(view.table.pendingAction, undefined);
	assertEquals(view.seats.map((seat) => seat.seatIndex), [0, 2]);
	assertEquals(view.seats[1].holeCards, ["7D", "2S"]);
	for (const player of view.table.playersPublic) {
		assertEquals(player.publicHoleCards, [null, null]);
		assertEquals(player.holeCards, undefined);
	}
});

// Deliver frames explicitly to reproduce a disconnect on either side of an action receipt.
async function withSockets(run) {
	const original = globalThis.WebSocket;
	const sockets = [];
	globalThis.document = new EventTarget();
	globalThis.WebSocket = class {
		static OPEN = 1;
		readyState = 1;
		sent = [];

		constructor(url) {
			this.url = url;
			sockets.push(this);
		}

		send(frame) {
			this.sent.push(JSON.parse(frame));
		}

		receive(message) {
			this.onmessage({ data: JSON.stringify(message) });
		}

		close() {
			this.readyState = 3;
		}
	};

	try {
		await run(sockets);
	} finally {
		sockets.at(-1)?.onclose?.({ code: 4000 });
		globalThis.WebSocket = original;
		delete globalThis.document;
	}
}

Deno.test("host reconnect confirms a lost result without applying the bet twice", () =>
	withSockets(async (sockets) => {
		let pot = 30;
		const host = createHostConnection({
			seats: [0, 2],
			getView: () => ({ table: { pot }, turn: pot === 30 ? turn : null }),
			onCreated: () => {},
			onPresence: () => {},
			onAction: () => {
				pot += 10;
				host.publish();
				return true;
			},
		});
		const first = sockets[0];
		first.onopen();
		assertEquals(first.sent, [{ type: "create", seats: [0, 2] }]);
		first.receive({ type: "created", tableId, hostToken: "host" });
		await Promise.resolve();
		const action = { type: "action", id: "move", action: "call", ...turn };
		first.receive(action);
		await Promise.resolve();
		assertEquals(first.sent.length, 3);
		assertEquals(first.sent[2].result, { id: "move", turnToken: "first", accepted: true });

		first.onclose({ code: 1006 });
		globalThis.dispatchEvent(new Event("online"));
		const second = sockets[1];
		second.onopen();
		assertEquals(new URL(second.url).pathname, `/${tableId}`);
		assertEquals(second.sent[0], { type: "join", token: "host" });
		second.receive({ type: "ready", revision: 1, pending: action, online: [2] });
		await Promise.resolve();
		assertEquals(pot, 40);
		assertEquals(second.sent[1], first.sent[2]);
		host.publish();
		await Promise.resolve();
		assertEquals(second.sent[2].result, undefined);
	}));

Deno.test("player links reject malformed codes and still connect to existing UUID tables", () =>
	withSockets((sockets) => {
		const previousLocation = globalThis.location;
		globalThis.location = new URL("https://tehes.github.io/poker/remoteTable.html");
		globalThis.history = { state: { seatToken: "secret" } };
		try {
			const options = { switchLink: { href: "hole-cards.html" }, onDisconnect: () => {} };
			for (const invalid of ["012345", "12345", "1234567", "12345a"]) {
				location.searchParams.set("tableId", invalid);
				assertEquals(connectPlayer(options), null);
			}
			const originalId = "00000000-0000-4000-8000-000000000001";
			location.searchParams.set("tableId", originalId);
			connectPlayer(options);
			assertEquals(sockets.length, 1);
			assertEquals(new URL(sockets[0].url).pathname, `/${originalId}`);
		} finally {
			globalThis.location = previousLocation;
			delete globalThis.history;
		}
	}));

Deno.test("player retries only an unconfirmed action for the same turn and stops after replacement", () =>
	withSockets((sockets) => {
		const previousLocation = globalThis.location;
		globalThis.location = new URL("https://tehes.github.io/poker/");
		globalThis.location = new URL(createSeatUrl("hole-cards.html", tableId, "secret"));
		globalThis.history = {
			replaceState(state, _title, url) {
				this.state = state;
				globalThis.location = url;
			},
		};
		try {
			const link = { href: "remoteTable.html" };
			let enabled;
			const player = connectPlayer({
				switchLink: link,
				onState: (_state, canAct) => enabled = canAct,
				onDisconnect: () => {},
			});
			assertEquals(location.hash, "");
			assertEquals(location.search, `?tableId=${tableId}`);
			assertEquals(new URL(link.href).search, location.search);
			assertEquals(new URL(link.href).hash, "#token=secret");
			const first = sockets[0];
			first.onopen();
			assertEquals(new URL(first.url).pathname, `/${tableId}`);
			assertEquals(first.sent[0], { type: "join", token: "secret" });
			assertEquals(first.url.includes("secret"), false);
			first.receive({ type: "ready", hostOnline: true });
			first.receive({ type: "state", turn });
			assertEquals(player.sendAction("first", { action: "call" }), true);
			assertEquals(player.sendAction("first", { action: "call" }), false);
			first.onclose({ code: 1006 });
			globalThis.dispatchEvent(new Event("online"));
			const second = sockets[1];
			second.onopen();
			second.receive({ type: "ready", hostOnline: false });
			second.receive({ type: "state", turn });
			assertEquals(enabled, false);
			assertEquals(second.sent.length, 1);
			second.receive({ type: "presence", hostOnline: true });
			second.receive({ type: "state", turn });
			assertEquals(second.sent[1], first.sent[1]);
			const receipt = { id: first.sent[1].id, turnToken: "first", status: "pending" };
			second.receive({ type: "receipt", ...receipt });
			second.receive({ type: "state", turn, receipt });
			assertEquals(enabled, false);
			second.receive({
				type: "state",
				turn: { ...turn, turnToken: "next" },
				receipt: { ...receipt, status: "rejected" },
			});
			assertEquals(enabled, true);
			assertEquals(player.sendAction("first", { action: "call" }), false);
			second.onclose({ code: 4001 });
			globalThis.dispatchEvent(new Event("online"));
			assertEquals(sockets.length, 2);
		} finally {
			globalThis.location = previousLocation;
			delete globalThis.history;
		}
	}));
