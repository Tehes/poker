import { DurableObject } from "cloudflare:workers";

const origins = new Set(["https://tehes.github.io", "http://127.0.0.1:5500", "http://localhost:5500"]);
const tablePath = /^\/(?:[1-9]\d{5}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;
const maxTableIdAttempts = 5;
const lifetime = 24 * 60 * 60 * 1000;
const joinTimeout = 60_000;
const maxSeats = 6;
const actions = new Set(["fold", "check", "call", "raise", "allin"]);

/* --------------------------------------------------------------------------------------------------
Request routing
---------------------------------------------------------------------------------------------------*/

export default {
	async fetch(request, env) {
		const url = new URL(request.url);
		const origin = request.headers.get("Origin");
		if (!origins.has(origin)) {
			return new Response(null, { status: 403 });
		}
		if (request.method !== "GET") {
			return new Response(null, { status: 405 });
		}
		if (url.pathname === "/health") {
			return Response.json({ ok: true }, {
				headers: { "Access-Control-Allow-Origin": origin, "Vary": "Origin", "Cache-Control": "no-store" },
			});
		}
		const create = url.pathname === "/new";
		if (!create && !tablePath.test(url.pathname)) {
			return new Response(null, { status: 404 });
		}
		if (url.search || request.headers.get("Upgrade")?.toLowerCase() !== "websocket") {
			return new Response(null, { status: 400 });
		}

		if (!create) {
			return env.TABLES.getByName(url.pathname.slice(1)).fetch(request);
		}

		const headers = new Headers(request.headers);
		for (let attempt = 0; attempt < maxTableIdAttempts; attempt++) {
			const tableId = String(100000 + crypto.getRandomValues(new Uint32Array(1))[0] % 900000);
			headers.set("X-Table-Id", tableId);
			const response = await env.TABLES.getByName(tableId).fetch(new Request(request, { headers }));
			if (response.status !== 409) {
				return response;
			}
		}
		return new Response(null, { status: 503 });
	},
};

/* --------------------------------------------------------------------------------------------------
Host snapshots and private player views
---------------------------------------------------------------------------------------------------*/

function validId(value) {
	return typeof value === "string" && value.length > 0 && value.length <= 64;
}

function createTable(seats) {
	if (
		!Array.isArray(seats) || seats.length < 2 || seats.length > maxSeats ||
		new Set(seats).size !== seats.length ||
		seats.some((seat) => !Number.isInteger(seat) || seat < 0 || seat >= maxSeats)
	) {
		return null;
	}
	return {
		hostToken: crypto.randomUUID(),
		seats: seats.map((seatIndex) => ({ seatIndex, token: crypto.randomUUID() })),
		revision: 0,
		view: null,
		turn: null,
		pending: null,
	};
}

function publicPlayer(player) {
	return {
		seatIndex: player.seatIndex,
		seatSlot: player.seatSlot,
		name: player.name,
		chips: player.chips,
		roundBet: player.roundBet,
		folded: player.folded,
		allIn: player.allIn,
		dealer: player.dealer,
		smallBlind: player.smallBlind,
		bigBlind: player.bigBlind,
		publicHoleCards: player.publicHoleCards,
		handStrengthLabel: player.handStrengthLabel,
		showWinProbability: player.showWinProbability,
		winProbability: player.showWinProbability ? player.winProbability : null,
		winner: player.winner,
		actionState: player.actionState,
		winnerReaction: player.winnerReaction,
	};
}

function applySnapshot(table, message) {
	const { revision, table: view, seats, turn, result } = message;
	if (!Number.isSafeInteger(revision) || revision <= table.revision) {
		return "stale-state";
	}
	if (
		!Array.isArray(view?.playersPublic) || view.playersPublic.length > maxSeats ||
		view.playersPublic.some((player) => !Number.isInteger(player?.seatIndex)) ||
		!Array.isArray(seats) || seats.length > table.seats.length ||
		seats.some((seat) => !table.seats.some((known) => known.seatIndex === seat?.seatIndex)) ||
		new Set(seats.map((seat) => seat.seatIndex)).size !== seats.length
	) {
		return "invalid-state";
	}
	if (
		turn !== null && (
			!validId(turn?.turnToken) || turn.seatIndex !== view.activeSeatIndex ||
			!seats.some((seat) => seat.seatIndex === turn.seatIndex) ||
			(turn.turnToken === table.turn?.turnToken && turn.seatIndex !== table.turn.seatIndex)
		)
	) {
		return "invalid-turn";
	}

	// Commit the host's decision and the resulting state in the same storage write.
	const pending = table.pending;
	const sameTurn = pending && turn?.turnToken === pending.turnToken;
	if (
		result !== undefined && (
			!pending || result?.id !== pending.id || result.turnToken !== pending.turnToken ||
			typeof result.accepted !== "boolean" || sameTurn
		)
	) {
		return "invalid-result";
	}
	if (pending && !sameTurn) {
		const seat = table.seats.find((seat) => seat.seatIndex === pending.seatIndex);
		seat.receipt.status = result?.accepted ? "accepted" : "rejected";
		table.pending = null;
	}

	// The browser owns the deck and decides when a card becomes public.
	table.view = {
		phase: view.phase,
		pot: view.pot,
		activeSeatIndex: view.activeSeatIndex,
		communityCards: view.communityCards,
		notifications: view.notifications,
		chipTransfer: view.chipTransfer,
		playersPublic: view.playersPublic.map(publicPlayer),
	};
	for (const seat of table.seats) {
		seat.view = seats.find((item) => item.seatIndex === seat.seatIndex) ?? null;
	}
	table.revision = revision;
	table.turn = turn;
	return null;
}

function sendState(socket, table, seat) {
	socket.send(JSON.stringify({
		type: "state",
		revision: table.revision,
		table: table.view,
		seat: seat.view,
		turn: table.turn?.seatIndex === seat.seatIndex ? table.turn : null,
		receipt: seat.receipt ?? null,
	}));
}

/* --------------------------------------------------------------------------------------------------
Table and WebSocket lifecycle
---------------------------------------------------------------------------------------------------*/

export class Table extends DurableObject {
	constructor(ctx, env) {
		super(ctx, env);
		ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
	}

	async fetch(request) {
		const create = new URL(request.url).pathname === "/new";
		const table = this.ctx.storage.kv.get("table");
		// The first host's socket reserves the ID until its create message arrives.
		if (create && (table || this.ctx.getWebSockets().length > 0)) {
			return new Response(null, { status: 409 });
		}
		if (!create && (!table || table.expires <= Date.now())) {
			return new Response(null, { status: 404 });
		}
		const [client, socket] = Object.values(new WebSocketPair());
		this.ctx.acceptWebSocket(socket);
		socket.serializeAttachment({
			create,
			tableId: request.headers.get("X-Table-Id"),
			deadline: Date.now() + joinTimeout,
		});
		await this.scheduleCleanup(table);
		return new Response(null, { status: 101, webSocket: client });
	}

	connections() {
		const online = new Map();
		for (const socket of this.ctx.getWebSockets()) {
			const { id } = socket.deserializeAttachment();
			if (id !== undefined && socket.readyState === WebSocket.OPEN) {
				online.set(id, socket);
			}
		}
		return online;
	}

	presence(id) {
		const online = this.connections();
		const host = online.get("host");
		online.delete("host");
		if (id === "host") {
			for (const socket of online.values()) {
				socket.send(JSON.stringify({ type: "presence", hostOnline: Boolean(host) }));
			}
		} else if (host) {
			host.send(JSON.stringify({ type: "presence", online: [...online.keys()] }));
		}
	}

	join(socket, attachment, message, table) {
		if (!attachment.deadline || attachment.deadline <= Date.now()) {
			socket.close(4000, "Session expired");
			return;
		}
		if (attachment.create) {
			const created = message.type === "create" && createTable(message.seats);
			if (table || !created) {
				socket.close(4000, "Invalid table");
				return;
			}
			created.expires = Date.now() + lifetime;
			this.ctx.storage.kv.put("table", created);
			socket.serializeAttachment({ id: "host" });
			socket.send(JSON.stringify({
				type: "created",
				tableId: attachment.tableId,
				hostToken: created.hostToken,
				seats: created.seats,
			}));
			return;
		}
		if (!table || table.expires <= Date.now() || message.type !== "join") {
			socket.close(4000, "Table unavailable");
			return;
		}

		const seat = table.seats.find((item) => item.token === message.token);
		const id = message.token === table.hostToken ? "host" : seat?.seatIndex;
		if (id === undefined) {
			socket.close(4000, "Invalid token");
			return;
		}
		const online = this.connections();
		const previous = online.get(id);
		if (previous) {
			previous.serializeAttachment({});
			previous.close(4001, "Connected elsewhere");
		}
		socket.serializeAttachment({ id });
		if (id === "host") {
			online.delete("host");
			socket.send(JSON.stringify({
				type: "ready",
				role: "host",
				online: [...online.keys()],
				revision: table.revision,
				pending: table.pending,
			}));
		} else {
			socket.send(JSON.stringify({
				type: "ready",
				role: "player",
				seatIndex: id,
				hostOnline: online.has("host"),
			}));
			if (table.view) {
				sendState(socket, table, seat);
			}
		}
		this.presence(id);
	}

	submitAction(socket, table, seatIndex, message) {
		const { id, turnToken, action, amount } = message;
		const seat = table.seats.find((item) => item.seatIndex === seatIndex);
		if (
			!validId(id) || !validId(turnToken) || !actions.has(action) ||
			(action === "raise" && (!Number.isSafeInteger(amount) || amount <= 0))
		) {
			return "invalid-action";
		}
		if (seat.receipt?.id === id && seat.receipt.turnToken === turnToken) {
			socket.send(JSON.stringify({ type: "receipt", ...seat.receipt }));
			return;
		}
		if (table.turn?.seatIndex !== seatIndex || table.turn.turnToken !== turnToken) {
			return "stale-turn";
		}
		if (table.pending) {
			return "action-pending";
		}
		const host = this.connections().get("host");
		if (!host) {
			return "host-offline";
		}

		table.pending = { id, turnToken, seatIndex, action, amount: action === "raise" ? amount : null };
		seat.receipt = { id, turnToken, status: "pending" };
		table.expires = Date.now() + lifetime;
		this.ctx.storage.kv.put("table", table);
		host.send(JSON.stringify({ type: "action", ...table.pending }));
		socket.send(JSON.stringify({ type: "receipt", ...seat.receipt }));
	}

	webSocketMessage(socket, message) {
		const attachment = socket.deserializeAttachment();
		const { id } = attachment;
		const limit = id === "host" ? 64 * 1024 : 1024;
		if (typeof message !== "string" || message.length > limit) {
			socket.close(4000, "Invalid message");
			return;
		}
		let data;
		try {
			data = JSON.parse(message);
		} catch (error) {
			console.warn("Invalid WebSocket JSON", error.name);
		}
		if (typeof data?.type !== "string") {
			socket.close(4000, "Invalid message");
			return;
		}

		const table = this.ctx.storage.kv.get("table");
		if (id === undefined) {
			return this.join(socket, attachment, data, table);
		}
		if (!table || table.expires <= Date.now()) {
			socket.close(4000, "Table expired");
			return;
		}
		let error;
		if (id === "host" && data.type === "state") {
			error = applySnapshot(table, data);
			if (!error) {
				table.expires = Date.now() + lifetime;
				this.ctx.storage.kv.put("table", table);
				const online = this.connections();
				for (const seat of table.seats) {
					const player = online.get(seat.seatIndex);
					if (player) {
						sendState(player, table, seat);
					}
				}
			}
		} else if (id === "host" && data.type === "end") {
			return this.end();
		} else if (id !== "host" && data.type === "action") {
			error = this.submitAction(socket, table, id, data);
		} else {
			error = "forbidden";
		}
		if (error) {
			socket.send(JSON.stringify({ type: "error", code: error }));
		}
	}

	disconnect(socket) {
		const { id } = socket.deserializeAttachment();
		if (id !== undefined) {
			socket.serializeAttachment({});
			this.presence(id);
		}
	}

	webSocketClose(socket) {
		this.disconnect(socket);
		if (socket.readyState === WebSocket.CLOSING) {
			socket.close(1000);
		}
	}

	webSocketError(socket) {
		this.disconnect(socket);
		socket.close(1011, "Connection interrupted");
	}

	// A single alarm covers both abandoned handshakes and the table's idle timeout.
	scheduleCleanup(table) {
		let next = table?.expires ?? Infinity;
		for (const socket of this.ctx.getWebSockets()) {
			const { deadline } = socket.deserializeAttachment();
			if (deadline) {
				if (deadline <= Date.now()) {
					socket.close(4000, "Join expired");
				} else {
					next = Math.min(next, deadline);
				}
			}
		}
		if (Number.isFinite(next)) {
			return this.ctx.storage.setAlarm(next);
		}
	}

	alarm() {
		const table = this.ctx.storage.kv.get("table");
		if (table && table.expires <= Date.now()) {
			return this.end();
		}
		return this.scheduleCleanup(table);
	}

	end() {
		for (const socket of this.ctx.getWebSockets()) {
			socket.serializeAttachment({});
			socket.close(4000, "Table closed");
		}
		return this.ctx.storage.deleteAll();
	}
}
