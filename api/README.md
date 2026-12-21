# Poker WebSocket backend

Each table has one SQLite-backed Cloudflare Durable Object. The host browser runs the game, keeps the deck, validates
moves and publishes views. The Worker stores the latest views, credentials and action receipts. It cannot run or recover
a game after the host loses its state.

The shared table and both player views use `js/shared/multiplayer.js` to connect to `wss://poker.tehes.workers.dev`.
Solo vs Bots and TV Poker run locally.

## Connections

Use `wss://<worker>/new` to create a table and `wss://<worker>/<tableId>` to reconnect or attach a player. The Worker
accepts `https://tehes.github.io`, `http://127.0.0.1:5500` and `http://localhost:5500`. Use JSON text frames, except for
literal `ping` and `pong` handled by Cloudflare's WebSocket Hibernation API. Send the first frame within 60 seconds.

New table IDs are six-digit strings from `100000` to `999999`. A pending host connection already reserves its ID.
If the ID is taken, the Worker tries another one before upgrading the connection. After five collisions it returns
HTTP 503 and the host's normal reconnect logic retries `/new`. Existing UUID tables remain reachable until they expire.

1. The host sends `{"type":"create","seats":[0,3]}` on `/new`. List the stable seat indexes of 2–6 humans (0–5),
   excluding bots. The socket becomes the host. The `created` reply contains `tableId`, `hostToken` and `seats` with one
   `{seatIndex, token}` per player.
2. Send each player only their own credential. The invitation uses `?tableId=<tableId>#token=<seatToken>`. The player
   page moves the token from the fragment into the current history entry so a refresh keeps the seat. The host token
   stays in memory. Keep cards and tokens out of WebSocket URLs and query strings.
3. On `/<tableId>`, send `{"type":"join","token":"…"}`. The token determines the role and seat. Player sockets receive
   `ready` with `role: "player"`, `seatIndex` and `hostOnline`, then the current private state if one exists.
   Reconnecting hosts receive `ready` with `role: "host"`, the latest `revision`, connected seat indexes in `online` and
   any unresolved `pending` action.
4. The host receives `presence` with the updated `online` list when a player connects or leaves. Players receive
   `presence` with `hostOnline` when the host connects or leaves.

A new socket for the same credential replaces the previous one (close code 4001). Stop retrying on 4001 or 4000 (invalid
session, expired or closed table). After a transport interruption, reconnect with the same credential. A host can send
`{"type":"end"}` to close all sockets and delete the table. Otherwise it expires 24 hours after creation, the last
published state or the last submitted action. Pings and reconnects do not extend the lifetime.

## Host updates

Send a complete snapshot after each change. Increase `revision` on every publication. Use a fresh `turnToken` per human
decision, including new attempts after a rejection. Set `turn` to `null` while no player can act. Keep the token
unchanged for visual updates to the same turn.

```json
{
	"type": "state",
	"revision": 1,
	"table": {
		"phase": "preflop",
		"pot": 30,
		"activeSeatIndex": 0,
		"communityCards": [],
		"playersPublic": [
			{ "seatIndex": 0, "name": "Alice", "publicHoleCards": [null, null] },
			{ "seatIndex": 3, "name": "Bob", "publicHoleCards": [null, null] }
		]
	},
	"seats": [
		{ "seatIndex": 0, "holeCards": ["AS", "KS"] },
		{ "seatIndex": 3, "holeCards": ["2H", "3H"] }
	],
	"turn": { "seatIndex": 0, "turnToken": "turn-1", "needToCall": 10 }
}
```

Everything in the public view, including notifications and revealed cards, must be safe for every player. Never send the
full engine state. Each player receives `state` with `revision`, the public `table`, their own `seat`, `turn` and last
`receipt`. Missing seats are cleared to `null`. Only the active seat receives a non-null `turn`. Host messages are
limited to 65,536 characters and player or handshake messages to 1,024.

## Actions and receipts

A player sends `{"type":"action","id":"move-1","turnToken":"turn-1","action":"raise","amount":60}`. Use a unique ID per
request. IDs and turn tokens are strings of 1–64 characters. Valid actions are `fold`, `check`, `call`, `raise`
(positive integer amount) and `allin`.

- The Worker checks the turn and connected host, stores one pending action and forwards it with the authenticated
  `seatIndex`. The player receives `receipt` with `id`, `turnToken` and `status: "pending"`. Repeating the same ID and
  turn returns the latest receipt.
- The host validates the action against the local game. Include
  `"result": {"id":"move-1","turnToken":"turn-1","accepted":true}` in the next snapshot with the new turn or `null`. Use
  `false` to reject. Advancing without a result rejects any unresolved action, for example when someone already acted at
  the shared table.
- The player's next state includes the final receipt with status `accepted` or `rejected`. On reconnect the host must
  reconcile `pending` with its local turn and last applied ID before publishing again. A lost confirmation must never
  cause a second bet.
- Errors use `{"type":"error","code":"…"}`. A stale turn, a different pending action or an offline host returns
  `stale-turn`, `action-pending` or `host-offline` without queuing a move.

## Local verification

With a global npm installation of `cf` 1.2.0, use its bundled `workerd` in one terminal. The temporary directory holds
local SQLite data. Run from the repository root.

```sh
workerd="$(dirname "$(command -v cf)")/../lib/node_modules/cf/node_modules/.bin/workerd"
"$workerd" test -d storage="$(mktemp -d)" api/local.capnp
"$workerd" serve -d storage="$(mktemp -d)" api/local.capnp
```

The local test forces collisions with a pending host and active tables, then exhausts the retry limit.
Only the test handler in `api/local.js` controls the random draws. It is excluded from deployment.

In a second terminal run the integration tests. The optional `--idle` case takes about a minute.

```sh
deno test --allow-net=127.0.0.1:8787 api/smoke.js -- --idle
sh api/deploy.sh --dry-run
```

## Deployment

Deploy the backend first. Check `cf auth whoami`, review the dry run and create the Worker once with `sh api/deploy.sh`
after pushing the backend. The script stages only `api/main.js` and its configuration for `cf deploy --prebuilt`.
Connect the repository in Workers Builds with production branch `master`, previews disabled, root `/` and no build
command.

- Deploy command — `npx --yes --package=cf@1.2.0 -- sh api/deploy.sh`
- Include watch paths — `api/main.js`, `api/worker.config.json`, `api/deploy.sh`

Keep module paths in the manifest, deploy script and watch paths aligned. Check the build's commit and outcome with
`cf builds list --worker <script-tag> --per-page 5`. Verify `GET /health` and WebSocket traffic before a separate
frontend push. The following test creates temporary tables on the specified Worker and closes them on success.

```sh
deno test --allow-net=<worker-host> api/smoke.js -- https://<worker-host>
```
