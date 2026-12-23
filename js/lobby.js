import QrCreator from "./qr-creator.js";
import { applyRemoteState, disconnectGuest, startGuestTable } from "./remoteTable.js";
import { connectGuest, createHostConnection, createSeatUrl } from "./shared/multiplayer.js";

const nameKey = "poker:player-name";
const setup = document.querySelector("#setup");
const code = document.querySelector("#table-code");
const name = document.querySelector("#player-name");
const play = document.querySelector("#play");
const hostTable = document.querySelector("#host-table");
const joinTable = document.querySelector("#join-table");
const watchBots = document.querySelector("#watch-bots");
const instructions = document.querySelector("#instructions-button");
const back = document.querySelector("#back");
const spectate = document.querySelector("#spectate");
const soloBots = document.querySelector("#solo-bots");
const multiplayerOptions = document.querySelector("#multiplayer-options");
const room = document.querySelector("#room");
const roomTitle = document.querySelector("#room-title");
const leave = document.querySelector("#leave");
const qr = document.querySelector("#table-qr");
const digits = document.querySelector("#digits");
const invite = document.querySelector("#invite-link");
const share = document.querySelector("#share-link");
const count = document.querySelector("#player-count");
const players = document.querySelector("#players");
const participant = document.querySelector("#participant-template");
const watchers = document.querySelector("#watchers");
const roomBots = document.querySelector("#room-bots");
const watch = document.querySelector("#watch");
const start = document.querySelector("#start-table");
const status = document.querySelector("#lobby-status");

const errors = {
	"Table full": "The table is full. You can still watch.",
	"Game in progress": "The game has started. You can still watch.",
	"Name taken": "That name is taken. Choose another name.",
	"Table closed": "The host closed the table.",
	"Connected elsewhere": "You joined on another device.",
};

let mode = "home";
let connection = null;
let hosting = false;
let playing = false;
let tableId = null;
let lobby = null;
let shareData = null;
let soloCount = 5;

function setStatus(text) {
	status.textContent = text;
	status.hidden = !text;
}

function renderBots(picker, bots, min, max) {
	picker.querySelector("output").value = bots;
	picker.querySelector("button").disabled = bots <= min;
	picker.lastElementChild.disabled = bots >= max;
}

function showSetup(nextMode) {
	mode = nextMode;
	const joining = mode === "join";
	setup.hidden = false;
	room.hidden = true;
	code.parentElement.hidden = !joining;
	code.disabled = !joining;
	soloBots.hidden = joining;
	multiplayerOptions.hidden = joining;
	watchBots.hidden = joining;
	instructions.hidden = joining;
	back.hidden = !joining;
	spectate.hidden = !joining;
	play.textContent = joining ? "Join Table" : "Play vs Bots";
	renderBots(soloBots, soloCount, 1, 5);
	setStatus("");
}

function showInvitation() {
	const url = new URL("./", location.href);
	url.searchParams.set("tableId", tableId);
	digits.textContent = tableId;
	invite.value = url.href;
	invite.hidden = true;
	const data = { title: "Texas Hold’em", url: url.href };
	shareData = typeof navigator.share === "function" && navigator.canShare?.(data) !== false ? data : null;
	share.textContent = shareData ? "Share link" : "Copy link";
	qr.replaceChildren();
	QrCreator.render({
		text: url.href,
		size: 320,
		fill: "#142942",
		background: "#fff",
		quiet: 4,
		radius: 0,
	}, qr);
}

function showRoom(message) {
	lobby = message;
	const { names, bots, host, watching, spectators, hostOnline } = lobby;
	if (room.hidden) {
		setup.hidden = true;
		room.hidden = false;
		roomTitle.textContent = hosting ? "Your table" : "Table lobby";
		leave.textContent = hosting ? "Close table" : "Leave";
	}
	count.textContent = `${names.length} / 6`;
	players.replaceChildren();
	for (const player of names) {
		const row = participant.content.cloneNode(true);
		row.querySelector("span").textContent = player;
		const labels = [];
		if (player === (hosting ? host : history.state.guest.name)) {
			labels.push("You");
		}
		if (player === host) {
			labels.push("Host");
		}
		row.querySelector("small").textContent = labels.join(" · ");
		players.append(row);
	}
	watchers.hidden = !spectators;
	watchers.textContent = `${spectators} watching${watching ? ` · ${host} (Host)` : ""}`;
	renderBots(roomBots, bots, 0, 6 - names.length);
	for (const button of roomBots.querySelectorAll("button")) {
		button.hidden = !hosting;
	}
	watch.parentElement.hidden = !hosting;
	watch.checked = watching;
	watch.disabled = watching && names.length === 6;
	start.hidden = !hosting;
	start.disabled = names.length + bots < 2;
	if (!hostOnline) {
		setStatus("Waiting for the host to reconnect…");
	} else if (!hosting) {
		setStatus(
			history.state.guest.watching ? "You’re watching. Waiting for the host…" : "Waiting for the host to start…",
		);
	} else {
		setStatus(start.disabled ? "Add bots or invite more players to start." : "");
	}
}

function resetConnection() {
	connection?.close();
	connection = null;
	lobby = null;
	tableId = null;
	const url = new URL(location.href);
	url.searchParams.delete("tableId");
	history.replaceState(null, "", url);
}

function onDisconnect(closed, reason) {
	if (playing) {
		if (!hosting) {
			disconnectGuest(closed);
		}
		return;
	}
	if (!closed) {
		start.disabled = true;
		setStatus("Reconnecting…");
		return;
	}
	resetConnection();
	showSetup(hosting ? "home" : "join");
	const fallback = hosting
		? "Couldn’t create a table. Check your connection."
		: "Table unavailable. Check the code and your connection.";
	setStatus(errors[reason] ?? fallback);
}

export function initLobby({ hostOptions, onStart, onGuest, onHome }) {
	function createRoom() {
		hosting = true;
		setStatus("Creating table…");
		connection = createHostConnection({
			...hostOptions,
			name: name.value,
			onCreated: (id) => {
				tableId = id;
				showInvitation();
			},
			onLobby: showRoom,
			onStarted: (lineup) => {
				playing = true;
				onStart(lineup, connection);
			},
			onDisconnect,
			onError: () => {
				if (!playing) {
					showRoom(lobby);
					setStatus("The table changed. Check the players and try again.");
				}
			},
		});
	}

	function joinRoom(session) {
		hosting = false;
		setStatus("Joining table…");
		tableId = session.tableId;
		connection = connectGuest({
			session,
			onReady: (guest) => {
				const url = new URL(location.href);
				url.searchParams.set("tableId", tableId);
				history.replaceState({ guest }, "", url);
				if (!playing) {
					showInvitation();
				}
			},
			onLobby: showRoom,
			onDisconnect,
			onState: (state, enabled) => {
				if (!playing) {
					playing = true;
					onGuest();
					// TODO: Decide when to offer the companion view for shared and remote tables.
					const link = session.watching ? null : createSeatUrl("hole-cards.html", tableId, session.token);
					startGuestTable(connection, link);
				}
				applyRemoteState(state, enabled);
			},
		});
	}

	try {
		name.value = localStorage.getItem(nameKey) ?? "";
	} catch (error) {
		console.warn("Could not read player name", error);
	}
	setup.addEventListener("submit", (event) => {
		event.preventDefault();
		if (connection) {
			return;
		}
		const watching = event.submitter === spectate;
		if (watching && !code.reportValidity()) {
			return;
		}
		if (!watching) {
			name.value = name.value.trim();
			if (!name.value) {
				name.reportValidity();
				return;
			}
			try {
				localStorage.setItem(nameKey, name.value);
			} catch (error) {
				console.warn("Could not save player name", error);
			}
		}
		if (mode === "join") {
			joinRoom({ tableId: code.value, name: watching ? undefined : name.value, watching });
		} else if (event.submitter === hostTable) {
			createRoom();
		} else {
			onStart({ names: [name.value], bots: soloCount, watching: false });
		}
	});
	joinTable.addEventListener("click", () => {
		if (!connection) {
			showSetup("join");
			code.focus();
		}
	});
	watchBots.addEventListener("click", () => {
		if (!connection) {
			onStart({ names: [], bots: 6, watching: true });
		}
	});
	for (const button of [back, leave]) {
		button.addEventListener("click", () => {
			if (hosting && connection) {
				connection.send({ type: "end" });
			}
			resetConnection();
			showSetup("home");
			onHome();
		});
	}
	soloBots.addEventListener("click", (event) => {
		if (event.target.matches("button")) {
			soloCount += event.target === soloBots.lastElementChild ? 1 : -1;
			renderBots(soloBots, soloCount, 1, 5);
		}
	});
	roomBots.addEventListener("click", (event) => {
		if (event.target.matches("button")) {
			const step = event.target === roomBots.lastElementChild ? 1 : -1;
			connection.send({ type: "configure", step });
		}
	});
	watch.addEventListener("change", () => connection.send({ type: "configure", watching: watch.checked }));
	start.addEventListener("click", () => {
		start.disabled = true;
		connection.send({ type: "start", revision: lobby.revision });
	});
	share.addEventListener("click", async () => {
		try {
			if (shareData) {
				await navigator.share(shareData);
				return;
			}
			await navigator.clipboard.writeText(invite.value);
			share.textContent = "Link copied";
		} catch (error) {
			if (error.name === "AbortError") {
				return;
			}
			console.warn("Could not share table link", error);
			invite.hidden = false;
			invite.select();
		}
	});

	const invitation = new URL(location.href).searchParams.get("tableId");
	if (invitation) {
		showSetup("join");
		if (/^[1-9]\d{5}$/.test(invitation)) {
			code.value = invitation;
			if (history.state?.guest?.tableId === invitation) {
				joinRoom(history.state.guest);
			}
		} else {
			setStatus("Enter a six-digit table code.");
		}
	} else {
		showSetup("home");
		onHome();
	}
}
