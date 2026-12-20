# Poker testing guide

Run the commands below from the repository root with Deno. Browser runs also require Chrome
or Chromium. Choose a fresh output path for each comparison so both sets of results remain available.

| What changed? | Where to start |
| --- | --- |
| Game rules, player profiles or a specific bot decision | Run `deno test` to check the fixed scenarios. |
| Bot logic or tournament flow | Run `deno task engine:batch` to inspect complete tournaments. |
| Browser integration, timers or animations | Run `deno task speedmode` to exercise the table in Chrome. |
| A strategy against particular opponents | Use [opponent matchups and replays](#opponent-matchups-and-replays). |

## Automated tests

```sh
deno test
```

The suite covers game rules, player profiles, bot decisions, matchup tools and batch analysis.
It includes fixed preflop and postflop scenarios for the opponent profiles.

## Engine batches

The [engine runner](../engineBatch.js) plays bot tournaments without launching a browser.
Start with the default 100 tournaments. Use 500 to check stability and 1,000 for the core
acceptance run described in the [Bot Tuning Playbook](./bot-tuning-playbook.md).

```sh
deno task engine:batch
deno task engine:batch:500
deno task engine:batch:1000
```

To change the number of tournaments, the hand limit per tournament or the output directory:

```sh
deno task engine:batch -- --runs=25 --max-hands=500
deno task engine:batch -- --out=tmp/poker-engine-latest
```

### Equity diagnostics

The optional equity pass runs **after** each tournament. It evaluates selected decisions
against the actual cards of opponents still in the hand. Those cards are unavailable to
the bot when it acts. The extra calculation makes runs slower.

```sh
deno task engine:batch:equity
deno task engine:batch -- --equity --equity-limit=1000
deno task engine:batch -- --equity-preflop --runs=10
```

The default equity pass covers postflop decisions. It evaluates turn and river outcomes
exactly, as well as flop outcomes within the board limit. `--equity-limit` caps the number
of decisions evaluated per tournament. Use `--equity-preflop` to include selected preflop
spots. For most preflop questions, check hand family, position, domination and playability first.

## Browser runs and debugging

The [speedmode runner](../speedmodeBatch.js) starts a local static server and opens
`index.html?speedmode=1&botdebug=detail` in headless Chrome. Use it to check startup,
DOM updates, timers, notifications, animations and browser integration. The default task
runs one tournament.

```sh
deno task speedmode
deno task speedmode:10
```

To specify a Chrome executable, run count or output directory:

```sh
CHROME_BIN="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" deno task speedmode -- --runs=3
deno task speedmode -- --out=tmp/poker-speedmode-latest
```

Speedmode enables `DEBUG_FLOW` automatically and shortens delays. If a hang only occurs at
normal speed, temporarily set `DEBUG_FLOW` to `true` in [js/app.js](../../js/app.js) and
inspect the timestamped betting actions in the browser console. Restore the setting afterwards.

## Reading batch results

The default output directories are `tmp/poker-engine-batch-YYYYMMDD-HHMMSS/` and
`tmp/poker-speedmode-batch-YYYYMMDD-HHMMSS/`. Both runners use the
[same analysis module](../speedmodeAnalysis.js).

| File | Contents |
| --- | --- |
| `summary.json` | Aggregate results for the whole batch. |
| `run-NN.json` | Metrics, player statistics and outcomes for one tournament. |
| `run-NN.details.json` | Hands, decisions and eliminations. Engine runs also include engine events. |
| `run-NN.log` | Browser console output from a speedmode run. |

Start with the batch summary, then open the relevant tournament's details. Match records
within that run using both `handId` and `decisionId`.

The detailed postflop logs use these labels:

| Label | Meaning |
| --- | --- |
| `Edge` | Hand score including the player's hole cards minus the board score. |
| `PMH` | The player has a made hand and the hole cards improve the score. |
| `PRE` | The private raise threshold is met (`Edge >= 0.05`). |
| `LT` | Type of improvement over the board, classified as `none`, `kicker`, `meaningful` or `structural`. |

## Opponent matchups and replays

The browserless matchup tools use fixed seeds and rotate seat assignments. The opponent pool
includes a self-play reference, a mixed table with TAG, LAG, Calling Station, and Nit profiles,
and a table with an extra LAG. Choose a fresh output path for each run.

| Task | When to use it |
| --- | --- |
| `engine:matchup` | Run full tournaments across lineups and compare action counts, chip results, and wins by seat role. |
| `engine:diagnose` | Find spots where the test bot behaves differently in self-play and in the mixed field. This writes `summary.json` and a compressed decision log. |
| `engine:experiment` | Compare baseline and candidate strategies in the same opponent field using paired tournaments. |
| `engine:replay` | Branch from the same cards and table state to compare an alternative decision through the end of the hand. |

```sh
deno task engine:matchup scripts/matchupPool.js tmp/matchup-pool.json
deno task engine:diagnose -- --runs=100 --out=tmp/matchup-diagnosis
deno task engine:experiment scripts/matchupAudit.js tmp/matchup-audit.json
deno task engine:replay scripts/matchupReplayAudit.js tmp/matchup-replay-audit.json
```

The experiment and replay examples run the same strategy on both sides to check reproducibility.
For your own comparisons, see the [Bot Tuning Playbook](./bot-tuning-playbook.md)
and [Matchup Experiment Guide](./matchup-experiments.md).
