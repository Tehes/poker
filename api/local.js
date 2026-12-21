import worker from "./main.js";
export { Table } from "./main.js";

// Only workerd test overrides the draw. Local serving and production use the real generator.
export default {
	fetch: worker.fetch,
	async test(_controller, env) {
		const draw = crypto.getRandomValues;
		const values = [0, 0, 899999, 0, 899999, 1];
		const sockets = [];
		const request = new Request("https://poker.local/new", {
			headers: { Origin: "http://localhost:5500", Upgrade: "websocket" },
		});

		async function open() {
			const response = await worker.fetch(request, env);
			if (response.status !== 101) {
				throw new Error(`Unexpected upgrade status ${response.status}`);
			}
			const socket = response.webSocket;
			socket.accept();
			sockets.push(socket);
			return socket;
		}

		async function create(socket, expectedId) {
			const reply = new Promise((resolve, reject) => {
				socket.addEventListener("message", resolve, { once: true });
				socket.addEventListener("close", () => reject(new Error("Host disconnected")), { once: true });
			});
			socket.send(JSON.stringify({ type: "create", seats: [0, 1] }));
			const message = JSON.parse((await reply).data);
			if (message.type !== "created" || message.tableId !== expectedId) {
				throw new Error(`Expected table ${expectedId}, got ${message.tableId}`);
			}
		}

		try {
			crypto.getRandomValues = (array) => {
				array[0] = values.shift() ?? 0;
				return array;
			};
			// Collide first with an unfinished handshake, then with both active tables.
			const pending = await open();
			await create(await open(), "999999");
			await create(pending, "100000");
			await create(await open(), "100001");
			const exhausted = await worker.fetch(request, env);
			if (exhausted.status !== 503) {
				throw new Error("Expected a bounded retry when all draws collide");
			}
		} finally {
			crypto.getRandomValues = draw;
			for (const socket of sockets) {
				if (socket.readyState === WebSocket.OPEN) {
					socket.send(JSON.stringify({ type: "end" }));
					socket.close();
				}
			}
		}
	},
};
