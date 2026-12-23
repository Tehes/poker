# Poker WebSocket backend

Each table has one SQLite-backed Cloudflare Durable Object. The host browser runs the game, keeps the deck, validates
moves and publishes views. The Worker stores the latest views, credentials and action receipts. It cannot run or recover
a game after the host loses its state.

The lobby and both player views use `js/shared/multiplayer.js` to connect to `wss://poker.tehes.workers.dev`.
Play vs Bots and Watch bots play run locally.

## Connections

Use `wss://<worker>/new` to create a table and `wss://<worker>/<tableId>` to reconnect or attach a player. The Worker
accepts `https://tehes.github.io`, `http://127.0.0.1:5500` and `http://localhost:5500`. Use JSON text frames, except for
literal `ping` and `pong` handled by Cloudflare's WebSocket Hibernation API. Send the first frame within 60 seconds.

New table IDs are six-digit strings from `100000` to `999999`. A pending host connection already reserves its ID.
If the ID is taken, the Worker tries another one before upgrading the connection. After five collisions it returns
HTTP 503 and the host can try creating a table again.

### Lobby

1. On `/new` send `{"type":"create","name":"Alice"}`. The host receives `created` with the six-digit `tableId`
   and a private `hostToken`. Share only `?tableId=<tableId>` via the invitation link or QR code.
2. On `/<tableId>` send `{"type":"join","name":"Bob"}` or `{"type":"join","watching":true}`. Player names must be
   unique after trimming and ignoring case, with a maximum length of 16 UTF-16 code units. A player receives a
   private `token` in `ready`. The browser retains it in the current history entry and includes it on reconnect.
   Spectators rejoin with `watching` and can still enter during play.
3. The server broadcasts `lobby` with `revision`, `host`, `hostOnline`, `watching` (the host's choice), ordered
   `names`, `bots` and the spectator count `spectators`. Disconnecting releases a guest's place before the deal.
   The host can send `{"type":"configure","step":-1}` (or `1`) to adjust the bot count, or
   `{"type":"configure","watching":true}` to free the host seat. By default bots fill the remaining places.
4. Only the host can send `{"type":"start","revision":4}` with the latest lobby revision. The Worker requires
   two to six participants including bots, checks that the lineup is current and binds guest credentials to
   permanent seat indexes. The playing host occupies index 0. With a watching host the first guest occupies index 0.
   The host receives `started` with `lineup` and publishes the first state. Guests stay on the same connection.
5. After start, reconnect with `{"type":"join","token":"…"}`. Host `ready` includes the final lineup in case
   the connection dropped before `started` arrived. The host needs to keep the game running in the original tab.

### Reconnecting during play

Keep the host token in memory and keep credentials out of query strings and WebSocket URLs. When switching between
the table and the cards-only view, the browser passes the player's token in a fragment and moves it into the
new history entry. Reconnecting players receive `ready` with `seatIndex` and `hostOnline`, then their private state.
Reconnecting hosts receive `ready` with the latest `revision`, connected seat indexes in `online` and any unresolved
`pending` action. A `presence` message updates the host's `online` list or the guests' `hostOnline` flag.

A new socket for the same credential replaces the previous one (close code 4001). Stop retrying on 4001 or 4000 (invalid
session, expired or closed table). After a transport interruption, reconnect with the same credential. A host can send
`{"type":"end"}` to close all sockets and delete the table. Otherwise it expires 24 hours after creation, the last
published state or the last submitted action. Pings and reconnects do not extend the lifetime.

## Host updates

Include the original player count in `table.seatCount` so clients can center their own seat.
Only remote human players need private entries in `seats`. A local host decision has a null `turn`. Spectators
receive null `seat`, `turn` and `receipt` fields.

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
		"seatCount": 2,
		"activeSeatIndex": 1,
		"communityCards": [],
		"playersPublic": [
			{ "seatIndex": 0, "name": "Alice", "publicHoleCards": [null, null] },
			{ "seatIndex": 1, "name": "Bob", "publicHoleCards": [null, null] }
		]
	},
	"seats": [
		{ "seatIndex": 1, "holeCards": ["2H", "3H"] }
	],
	"turn": { "seatIndex": 1, "turnToken": "turn-1", "needToCall": 10 }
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
