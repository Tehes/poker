# Digital Poker Table

[Play in your browser](https://tehes.github.io/poker/) · [License and usage](#license-and-usage)

Play a Texas Hold’em tournament with two to six players using virtual chips. Put a tablet in
the middle of the table and let everyone use their phones for private cards and bets. Friends
playing from elsewhere can see the full table on their own screens. For a solo game, take a
seat against bots that remember how you played in previous tournaments.

![Showdown at a six-player table](img/demo.png?v=2)

## 🎮 Main Play Modes

The number of names you enter before pressing **Start** determines how the table plays.
Bots fill any seats you leave blank.

- **Solo vs Bots** – Enter only your name. Your cards stay face up on the main screen, and you
  play directly on that device.
- **Multiplayer** – Enter two or more names. Each player gets a private seat link. You can play
  together in the same room, remotely, or with a mix of both.
- **Spectator / TV Poker** – Leave every name blank to watch the bots play a tournament with
  their cards face up. Follow the odds as the community cards land.

## 🚀 Getting Started

1. [Open the table](https://tehes.github.io/poker/) in a browser. No installation or account is required.
2. Enter the players’ names. Close any seats you want to leave out, keeping at least two.
   On a shared tablet, you can rotate each seat to face the person sitting there.
3. Press **Start**. The table deals the cards, posts the blinds and guides each turn.
4. In multiplayer, scan the QR code at your seat or open its private link. Keep the host tab open
   throughout the tournament.

## 🎯 Key Features

- **Adaptive opponents** – In solo play, bots combine what they observe at the table with your
  play from up to ten previous tournaments. They adjust their betting decisions as they
  learn how often you raise, call or fold.
- **Mid-hand saves** – Pick up an unfinished solo game in the same browser, even if you left
  halfway through a betting round. The table restores the deck, bets and whose turn it was.
- **Private cards and remote play** – Check your cards on your phone at a shared table,
  or switch to the full table view to follow the board and other players from a distance.
  You can act from either view and turn on a sound alert for your turn.
- **Live win percentages** – From the flop onward, TV Poker and all-in runouts show how each
  hand’s chances change. The engine evaluates every possible way to complete the board from
  the remaining deck and divides the credit for ties equally.
- **Session stats and personal history** – Review everyone’s results after a hand, including
  eliminated players. In **My profile**, compare your latest solo tournament, your last ten
  and your overall results, from finishing positions to preflop raises and showdown wins.
- **Fast Forward** – Once all human players have folded or been eliminated, speed through the
  remaining bot action. If no human has chips left after that hand, the game stays in fast
  forward until a winner remains.
- **Offline play** – Once the browser has cached the game, you can play solo or watch TV Poker
  without an internet connection.

| Multiplayer companion | Solo player profile |
| :---: | :---: |
| ![Private cards, betting controls and betting history](img/companion.png?v=2) | ![Tournament results and preflop statistics](img/profile.png?v=2) |

*Both screenshots use example data.*

---

## ♠️ The Poker Engine

The [game engine](js/gameEngine.js) runs in the host browser. It tracks who can act, how much
each player has committed and which pots they can win. The same code can play entire tournaments
without a browser, so a tricky hand at the table can become a repeatable test.

### When can you raise again?

Once you’ve acted in a betting round, you can raise again if the amount you now need to
call is at least the size of the last full bet or raise. Several short all-ins can add up
to a full raise for some players while leaving others with only the option to call or fold.

The [betting logic](js/shared/actionModel.js) calculates that increase separately for each
player. The shared table and both phone views use the same calculation. When a raise is too
small, the bet slider flags it in red and snaps to the minimum legal raise on release.

### Who wins which chips?

The engine builds the **main pot** and any **side pots** from each player’s total contribution
to the hand. Once a player is all-in, any chips other players match above that amount go into
side pots. The engine returns uncalled chips to the bettor and excludes them from winnings.

Each pot goes to the best hand among the players who contributed to it and stayed in the hand.
Folded players leave their chips in the pot. When hands tie, the engine splits the pot evenly
and awards any odd chips to the winners in table order, starting left of the dealer.

### From six players to heads-up

The blinds rise every six hands, starting at 10/20, then 20/40, 30/60 and 40/80. Counting hands
keeps the pace consistent as the table shrinks. When two players remain, the dealer posts the
small blind and acts first before the flop. The big blind acts first on later streets.

---

## 🌐 Shared Table & Multiplayer

The host keeps the deck and runs the game. A Cloudflare Worker connects the players over
WebSockets, and a Durable Object holds the latest views for that table. The host can keep
processing bets locally during a network interruption. Remote players need a connection to
receive new cards and act.

### One table, different views

The host [builds a public view and a private view for each human seat](js/shared/syncViewModel.js).
The public view carries the community cards, stacks, bets and any cards revealed at the table.
The [server](api/main.js) sends each player that public view plus their own seat’s private cards.
Only the player whose turn it is receives the available actions.

Scan your seat’s QR code for the compact companion view or open its link for the full remote
table. Both use the same seat. You can switch between them while waiting for your turn.
Opening that seat on another device disconnects the previous one. If someone loses their link,
the host can tap the inactive seat’s status badge to bring the invitation back.

If only one human remains against bots, that player’s cards become visible on the shared table
from the next hand onward.

### What if the connection drops during a bet?

Each action carries an ID and a token for that specific turn. If the connection drops before
confirmation arrives, the [multiplayer client](js/shared/multiplayer.js) can retry the action
with the same ID on reconnect, provided it’s still your turn. The host and server use the
recorded result to prevent the same bet from moving chips twice.

---

## 🤖 How the Bots Play

The [bots](js/bot.js) make decisions using their own cards, the public board, bets and observed
play. They use heuristics to weigh the strength of a hand against the price of continuing and the
risk of elimination. The win percentages you see in TV Poker play no part in those decisions.

### What do the hole cards add?

Because everyone shares the community cards, bots assess the extra strength their hole cards
bring to a hand. When deciding whether to call, they consider whether they pair a high or low
card on the board and which draws are still possible.

### Reading opponents across tournaments

In Solo vs Bots, the [local player profile](js/playerProfile.js) gives the bots a starting
point for reading your play. They combine observations from up to ten completed tournaments
with hands played in the current game. Resuming a save restores the same starting history.
Each tournament contributes to your career totals only once.

Bots track how often opponents voluntarily enter a pot (VPIP), raise before the flop (PFR),
fold, defend their blinds, play aggressively and win at showdown. They give these tendencies
more weight as they observe more hands. In a multiway pot, the group estimate includes only
opponents still in the hand.

### How a decision develops

- **Tournament pressure** – The M-ratio measures how many rounds of blinds a stack can cover.
  As that cushion shrinks, bots adjust which hands they’ll open, call with or shove.
- **Preflop ranges and sizing** – Position, stack depth, hand strength and the action so far
  shape opening raises, calls and reraises. A raise followed by a call can set up a squeeze.
- **Pot odds and survival** – Bots weigh the cost of a call against the pot, their remaining
  stack and the risk of elimination. A small bet can keep a marginal hand in play.
- **Board texture** – A coordinated flop with several possible draws gives a bot more reason
  to protect a made hand. A dry board can leave more room to bluff.
- **Bluffing and bluff-catching** – Bots consider the bet size and their opponent’s tendencies
  when deciding whether a modest hand can beat a bluff. A check can also conceal a strong hand
  that the bot plans to raise if someone bets.
- **Taking the initiative** – When everyone checks to a bot, it can bet to pick up the pot.
  The number of opponents, the board and how often those opponents fold all matter.
- **Planning across streets** – A preflop raiser can plan a continuation bet on the flop and
  a second bet on the turn. A new community card, a raise or another caller can change that plan.

After winning an uncontested pot postflop, a bot will occasionally show one or both cards.
It’s a rare glimpse of what was behind the bet.

---

## 🔎 How the Bots Are Tested

The [replay tool](scripts/matchupReplay.js) compares alternative decisions from the same
starting point. It keeps the cards, stacks and bets identical up to the decision, then plays
each alternative through to the end of the hand. Comparing outcomes across many hands helps
distinguish recurring mistakes from bad luck.

The same game engine can also run thousands of tournaments without a browser. Strategy
comparisons pair tournaments using the same random seed and rotate seats to account for
position. Opponents range from tight, selective players to aggressive reraisers and players
who call often. A change that works against one lineup can backfire against another.

The [batch analysis](scripts/docs/testing.md#reading-batch-results) shows how often bots fold,
call or raise in similar situations. This can reveal changes in strategy even when overall
win rates stay the same.

The analysis can use hidden cards after a tournament to measure how much equity a hand had.
During play, each bot makes its decision using its own cards and what it can observe at the table.

---

## 📶 Offline Use & Limitations

- **Solo and TV Poker** run locally once the Service Worker has cached the game. The browser
  installs updates in the background and reloads the table when a new version takes over. If offline,
  the browser waits until you reconnect.
- **Solo saves and profiles** belong to the browser on that device. The profile keeps career
  totals and the ten most recent results. Clearing browser data removes both saves and profiles.
- **Multiplayer** needs the host tab to stay open. The server stores table views, seat credentials
  and action receipts for up to 24 hours after the last table update or player action. It cannot
  resume a game if the host loses its state.
- **Seat links are private.** Anyone with your link can see your cards and act for you.
- **Blind levels** follow a fixed schedule. Players cannot customize the interval or amounts.

---

## 🛠️ Tech Stack

- **Vanilla HTML, CSS and JavaScript** for the shared table and both player views
- **JavaScript game engine** shared by the browser and the tournament simulations
- **Deno** for automated tests, tournament batches, hand replays and accelerated browser runs
- **Service Worker** for offline play and updates
- **Cloudflare Workers, Durable Objects and WebSockets** for multiplayer synchronization

---

## License and usage

This project is [source-available](LICENSE.txt). It is not open source.

You may view and modify the code for personal, educational, and non-commercial purposes.

If you publicly redistribute this project or a modified version of it, you must:

- link to the original project: [https://github.com/Tehes/poker](https://github.com/Tehes/poker)
- include a visible in-app attribution such as “Based on Poker by Tehes” with a link to the original project
- clearly mark your version as modified and unofficial

Commercial use, paid hosting, resale, and misleading rebranding are not allowed without prior written permission.

---

## 🙌 Credits

- [pokersolver](https://github.com/goldfire/pokersolver) for hand ranking logic
- [qr-creator](https://github.com/nimiq/qr-creator) for QR code generation
