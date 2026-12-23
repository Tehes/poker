# Digital Poker Table

[Play in your browser](https://tehes.github.io/poker/) · [License and usage](#license-and-usage)

Play Texas Hold’em in your browser with friends, bots or both. Each table seats two to six
players. Everyone starts with 2,000 virtual chips, and the last player standing wins.

![Showdown at a six-player table](img/demo.png?v=2)

## 🎮 Main Play Modes

- **Play vs Bots** – Choose one to five opponents for a solo tournament.
- **Multiplayer** – Play with friends online or around the same table. Each player gets
  a private view of their cards.
- **Join as spectator** – Follow the board, bets and chip stacks in a live game.
- **Watch bots play** – Watch six bots play a tournament with all hole cards face up.
  Follow the odds as the community cards land.

## 🚀 Playing with friends

1. [Open Poker](https://tehes.github.io/poker/), enter your name and select **Create Table**.
   To host without taking a seat, select **Watch instead of playing**.
2. Share the lobby link or QR code. Friends can also enter the six-digit code under **Join Table**.
3. As friends join, they take the place of bots. Set **Bots** to zero to play with friends only.
4. When everyone is in the lobby, select **Start Game**. Keep the host tab open until the game ends.

Playing in the same room? Open the invitation on a tablet and select **Join as spectator**.
Use the rotation icons to turn each seat toward the person sitting there.

## 🎯 Key Features

- **Adaptive opponents** – In solo play, bots combine what they observe at the table with your
  play from up to ten previous tournaments. They adjust their betting decisions as they
  learn how often you raise, call or fold.
- **Mid-hand saves** – Pick up an unfinished solo game in the same browser, even if you left
  halfway through a betting round. The table restores the deck, bets and whose turn it was.
- **Companion view** – If you join a friend’s table, you can switch between the full table
  and a compact view of your cards and betting controls while you wait for your turn.
  You can enable a turn alert in either view.
- **Live win percentages** – Follow each hand’s chances from the flop onward in **Watch bots play**
  and during all-in runouts. The engine evaluates every possible way to complete the board from
  the remaining deck and divides the credit for ties equally.
- **Session stats and personal history** – Review everyone’s results after a hand, including
  eliminated players. In **My profile**, compare your latest solo tournament, your last ten
  and your overall results, from finishing positions to preflop raises and showdown wins.
- **Fast Forward** – Once all human players have folded or been eliminated, speed through the
  remaining bot action. If no human has chips left after that hand, the game stays in fast
  forward until a winner remains.
- **Offline play** – Once the browser has cached the game, you can play solo or watch bots play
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
player. When a raise is too small, the bet slider flags it in red and snaps to the minimum
legal raise on release.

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

The host [separates public and private information](js/shared/syncViewModel.js) before
sending an update. Spectators see the community cards, stacks, bets and any cards revealed
at the table. The [server](api/main.js) sends each seated guest their own hole cards
and, on their turn, the available actions.

When a guest takes a seat, the browser stores a private token in the tab’s history.
That token lets the guest reload the tab or switch views without losing their seat.

### What if the connection drops during a bet?

Each action carries an ID and a token for that specific turn. If the connection drops before
confirmation arrives, the [multiplayer client](js/shared/multiplayer.js) can retry the action
with the same ID on reconnect, provided it’s still your turn. The host and server use the
recorded result to prevent the same bet from moving chips twice.

---

## 🤖 How the Bots Play

The [bots](js/bot.js) make decisions using their own cards, the public board, bets and observed
play. They use heuristics to weigh the strength of a hand against the price of continuing and the
risk of elimination. Bots make those decisions independently of the win percentages shown to spectators.

### What do the hole cards add?

Because everyone shares the community cards, bots assess the extra strength their hole cards
bring to a hand. When deciding whether to call, they consider whether they pair a high or low
card on the board and which draws are still possible.

### Reading opponents across tournaments

In solo play, the [local player profile](js/playerProfile.js) gives the bots a starting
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

- **Play vs Bots** and **Watch bots play** work offline once the Service Worker has cached
  the game. The browser installs updates in the background and reloads the table when a new
  version takes over. If offline, the browser waits until you reconnect.
- **Solo saves and profiles** belong to the browser on that device. The profile keeps career
  totals and the ten most recent results. Clearing browser data removes both saves and profiles.
- **Multiplayer** needs the host tab to stay open. The server stores table views, seat credentials
  and action receipts for up to 24 hours after the last table update or player action. It cannot
  resume a game if the host loses its state.
- **Invitations** – Share the link from the lobby. Keep the links for switching views
  private. Anyone who opens one can see your cards and play your hand.
- **Blind levels** follow a fixed schedule. Players cannot customize the interval or amounts.

---

## 🛠️ Tech Stack

- **Vanilla HTML, CSS and JavaScript** for the lobby, poker table and companion view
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
