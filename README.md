# Digital Poker Table

[Play in your browser](https://tehes.github.io/poker/) · [License and usage](#license-and-usage)

Play a Texas Hold’em tournament with two to six players using virtual chips. Put a tablet in
the middle of the table and let everyone use their phones for private cards and bets. Friends
playing from elsewhere can see the full table on their own screens. For a solo game, take a
seat against bots that remember how you played in previous tournaments.

![Six-player showdown where aces and threes beat jacks and threes](img/demo.png)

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
  play from up to ten previous tournaments. A habit like folding your big blind to frequent
  raises can influence how often a bot tries to steal it.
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
| ![Private cards, a 120-chip call and the betting history](img/companion.png) | ![Tournament results and preflop statistics](img/profile.png) |

*Both screenshots use example data.*

---

## ♠️ The Poker Engine

The [game engine](js/gameEngine.js) runs in the host browser. It tracks who can act, how much
each player has committed and which pots they can win. The same code can play entire tournaments
without a browser, so a tricky hand at the table can become a repeatable test.

### When can you raise again?

Suppose Alex bets 100 chips. Bea goes all-in for 140, Chris calls 140 and Dani goes all-in
for 200. Neither all-in individually raised the bet by a full 100 chips.

| Player | Already in | Extra chips to call | Can raise again at 200? |
| --- | ---: | ---: | --- |
| Alex | 100 | 100 | Yes |
| Chris | 140 | 60 | No, if Alex just calls |

Alex now faces a full raise in total. Chris has already acted at 140 and faces only 60 more.
The [betting logic](js/shared/actionModel.js) checks the increase each player faces against
the size of the last full bet or raise. That’s why two players facing the same bet can have
different options. The shared table and both phone views use the same calculation. When a
raise is too small, the bet slider flags it in red and snaps to the minimum legal raise on release.

### Who wins which chips?

Three players reach showdown after committing 100, 250 and 400 chips. Each contributes
100 to the **300-chip main pot**, so all three can win it. The two larger stacks have matched
another 150 each and compete for a **300-chip side pot**. The remaining 150 go back to the
biggest contributor. That refund doesn’t count as a win in the player’s stats.

The engine builds each pot from the amounts players contributed. Folded players leave their
chips in the pot but lose their claim to it. When hands tie, the engine splits the pot in whole
chip units and awards any odd chips to the winners in table order, starting left of the dealer.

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

Imagine tapping **Call** just as your phone loses its connection. The host may have accepted the
call even though the confirmation never reached your phone. Each action carries an ID and a
token for that specific turn. On reconnect, the [multiplayer client](js/shared/multiplayer.js)
can retry an unconfirmed action with the same ID if it’s still your turn. The host and server
use the recorded result to keep a single call from moving chips twice.

---

## 🤖 How the Bots Play

The [bots](js/bot.js) make decisions using their own cards, the public board, bets and observed
play. They use heuristics to weigh the strength of a hand against the price of continuing and the
risk of elimination. The win percentages you see in TV Poker play no part in those decisions.

### What do the hole cards add?

Look at the showdown in the first screenshot. The board is **A♠ J♠ 3♥ 3♣ 2♦**. Both players
show `2 Pair`, and everyone at the table can use the pair of threes.

- Bot 1 holds **9♠ A♣** and makes aces and threes.
- Bot 3 holds **J♣ 9♦** and makes jacks and threes.

A bot deciding whether to call needs to know which pair its own cards made. On this board,
any opponent holding an ace already beats Bot 3. That distinction matters especially when
a bet gets expensive. The bots evaluate how much their private cards improve the board,
including whether they pair a high or low board card and which draws are still possible.

### Reading opponents across tournaments

In Solo vs Bots, the [local player profile](js/playerProfile.js) gives the bots a starting
point for reading your play. They combine observations from up to ten completed tournaments
with hands played in the current game. Resuming a save restores the same starting history.
Each tournament contributes to your career totals only once.

For example, when you’re heads-up and the bot has the small blind, it considers how often
you’ve folded your big blind to a steal attempt. If you frequently give up the blind, the bot
can open with a wider range. It waits for enough opportunities to judge the pattern and gives
the evidence more weight as the sample grows.

Bots also track how often opponents voluntarily enter a pot (VPIP), raise before the flop (PFR),
fold, play aggressively and win at showdown. In a multiway pot, the group estimate includes
only opponents still in the hand.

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

Suppose a bot faces a bet on the turn and folds. Would calling have worked out better?
The [replay tool](scripts/matchupReplay.js) can return to that decision with the same cards,
stacks and bets, then play out the rest of the hand both ways. Comparing many such hands helps
separate a recurring mistake from a single unlucky river.

The same game engine can also run thousands of tournaments without a browser. Strategy
comparisons pair tournaments using the same random seed and rotate seats to account for
position. Opponents range from tight, selective players to aggressive reraisers and players
who call often. A change that works against one lineup can backfire against another.

The analysis can use hidden cards after a tournament to measure how much equity a hand had.
During play, each bot makes its decision using its own cards and what it can observe at the table.

One [paired-board experiment](scripts/docs/bot-tuning-learnings.md#2026-08-22-paired-board-private-pair-calls)
tested the distinction in the opening screenshot. In a comparison of two 1,000-tournament
batches, bots called less often when their hole cards paired a lower board card (80.5% down
to 69.7%). When they paired the highest card, the call rate barely changed (82.2% to 81.7%).
The overall call rate alone would have hidden that difference.

The [batch analysis](scripts/speedmodeAnalysis.js) also flags decisions for review, including
premium preflop folds, bluff raises with made hands and postflop all-in reraises with little
apparent advantage. Reviewing the hand in context helps distinguish a bad decision from a
sound play that triggered a warning.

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
