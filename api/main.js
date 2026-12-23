import { DurableObject } from "cloudflare:workers";

const origins = new Set(["https://tehes.github.io", "http://127.0.0.1:5500", "http://localhost:5500"]);
const tablePath = /^\/[1-9]\d{5}$/;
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

function playerName(value) {
	if (typeof value !== "string" || value.length > 16 || /\p{Cc}/u.test(value)) {
		return "";
	}
	return value.trim();
}

function createTable(host) {
	return {
		hostToken: crypto.randomUUID(),
		lobby: { host, watching: false, guests: [], botLimit: maxSeats, revision: 0 },
		seats: [],
		expires: Date.now() + lifetime,
		revision: 0,
		view: null,
		turn: null,
		pending: null,
	};
}

function getLineup({ host, watching, guests, botLimit }) {
	const names = guests.map(({ name }) => name);
	if (!watching) {
		names.unshift(host);
	}
	return { names, watching, bots: Math.min(botLimit, maxSeats - names.length) };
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
		seatCount: view.seatCount,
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
		seat: seat?.view ?? null,
		turn: seat && table.turn?.seatIndex === seat.seatIndex ? table.turn : null,
		receipt: seat?.receipt ?? null,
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
		if (!create && (!(table?.lobby || table?.lineup) || table.expires <= Date.now())) {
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

	broadcastLobby(table) {
		const online = this.connections();
		const lobby = table.lobby;
		lobby.revision++;
		this.ctx.storage.kv.put("table", table);
		const message = JSON.stringify({
			type: "lobby",
			revision: lobby.revision,
			host: lobby.host,
			hostOnline: online.has("host"),
			spectators: [...online.keys()].filter((id) => id.startsWith("watch-")).length + Number(lobby.watching),
			...getLineup(lobby),
		});
		for (const socket of online.values()) {
			socket.send(message);
		}
	}

	configureLobby(table, message) {
		const lobby = table.lobby;
		if (typeof message.watching === "boolean") {
			if (!message.watching && lobby.guests.length === maxSeats) {
				return "table-full";
			}
			lobby.watching = message.watching;
		} else if (message.step === -1 || message.step === 1) {
			const { names, bots } = getLineup(lobby);
			const next = Math.max(0, bots + message.step);
			lobby.botLimit = next >= maxSeats - names.length ? maxSeats : next;
		} else {
			return "invalid-settings";
		}
		this.broadcastLobby(table);
	}

	start(socket, table, revision) {
		const { lobby } = table;
		const lineup = getLineup(lobby);
		const online = this.connections();
		if (lobby.revision !== revision || lobby.guests.some(({ token }) => !online.has(token))) {
			return "lobby-changed";
		}
		if (lineup.names.length + lineup.bots < 2) {
			return "too-few-players";
		}

		// Freeze the order once. Only the guest who claimed a place can reconnect to it.
		table.lineup = lineup;
		for (const { token } of lobby.guests) {
			const seatIndex = table.seats.length + (lobby.watching ? 0 : 1);
			table.seats.push({ seatIndex, token });
			online.get(token).serializeAttachment({ id: seatIndex });
		}
		delete table.lobby;
		this.ctx.storage.kv.put("table", table);
		socket.send(JSON.stringify({ type: "started", lineup }));
		this.presence();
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
			host.send(JSON.stringify({ type: "presence", online: [...online.keys()].filter(Number.isInteger) }));
		}
	}

	join(socket, attachment, message, table) {
		if (!attachment.deadline || attachment.deadline <= Date.now()) {
			socket.close(4000, "Session expired");
			return;
		}
		if (attachment.create) {
			const host = playerName(message.name);
			if (table || message.type !== "create" || !host) {
				socket.close(4000, "Invalid table");
				return;
			}
			const created = createTable(host);
			socket.serializeAttachment({ id: "host" });
			socket.send(JSON.stringify({
				type: "created",
				tableId: attachment.tableId,
				hostToken: created.hostToken,
			}));
			this.broadcastLobby(created);
			return;
		}
		if (!table || table.expires <= Date.now() || message.type !== "join") {
			socket.close(4000, "Table unavailable");
			return;
		}

		const { lobby } = table;
		const online = this.connections();
		const seat = table.seats.find((item) => item.token === message.token);
		let id = message.token === table.hostToken ? "host" : seat?.seatIndex;
		if (id === undefined && message.watching === true) {
			id = `watch-${crypto.randomUUID()}`;
		} else if (id === undefined && lobby && message.name !== undefined) {
			const name = playerName(message.name);
			const guest = lobby.guests.find((guest) => guest.token === message.token);
			if (guest) {
				id = guest.token;
			} else if (!name || !online.has("host")) {
				return socket.close(4000, "Table unavailable");
			} else if (getLineup(lobby).names.length >= maxSeats) {
				return socket.close(4000, "Table full");
			} else if (
				[lobby.host, ...lobby.guests.map((item) => item.name)].some((item) =>
					item.toLowerCase() === name.toLowerCase()
				)
			) {
				return socket.close(4000, "Name taken");
			} else {
				id = crypto.randomUUID();
				lobby.guests.push({ name, token: id });
			}
		}
		if (id === undefined) {
			socket.close(4000, table.lineup && message.name ? "Game in progress" : "Invalid token");
			return;
		}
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
				online: [...online.keys()].filter(Number.isInteger),
				lineup: table.lineup,
				revision: table.revision,
				pending: table.pending,
			}));
		} else {
			const watching = typeof id === "string" && id.startsWith("watch-");
			socket.send(JSON.stringify({
				type: "ready",
				role: watching ? "spectator" : "player",
				token: lobby && !watching ? id : undefined,
				seatIndex: seat?.seatIndex,
				hostOnline: online.has("host"),
			}));
			if (table.view) {
				sendState(socket, table, seat);
			}
		}
		if (lobby) {
			this.broadcastLobby(table);
		} else {
			this.presence(id);
		}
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
		if (id === "host" && table.lobby && data.type === "configure") {
			error = this.configureLobby(table, data);
		} else if (id === "host" && table.lobby && data.type === "start") {
			error = this.start(socket, table, data.revision);
		} else if (id === "host" && table.lineup && data.type === "state") {
			error = applySnapshot(table, data);
			if (!error) {
				table.expires = Date.now() + lifetime;
				this.ctx.storage.kv.put("table", table);
				const online = this.connections();
				for (const [id, player] of online) {
					if (id !== "host") {
						sendState(player, table, table.seats.find((seat) => seat.seatIndex === id));
					}
				}
			}
		} else if (id === "host" && data.type === "end") {
			return this.end();
		} else if (Number.isInteger(id) && data.type === "action") {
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
			const table = this.ctx.storage.kv.get("table");
			if (table?.lobby) {
				table.lobby.guests = table.lobby.guests.filter((guest) => guest.token !== id);
				this.broadcastLobby(table);
			} else {
				this.presence(id);
			}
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
