# Poker Guidelines

## Visual design

Preserve the edge-to-edge blue felt, seat layout and Secular One typography. Refine existing
surfaces without adding visual complexity. Reuse the colors and shadows in [style.css](css/style.css).

Keep three layers distinct under soft light from the upper left.

- **Table.** Use fine, low-contrast fibers and broad, diffuse lighting. Avoid coarse grain and
  leather-like texture. Mark empty card slots with a thin, solid outline directly on the felt.
  Use shallow inner shadows to press information fields into the felt. Keep the text legible.
- **Objects on the table.** Ground cards and chip stacks with contact shadows. Give buttons,
  nameplates and position markers fine edges and subtly embossed lettering. Use warm, matte
  gold for key actions, chip values, the active seat and the winner's rim. Keep D, SB and BB
  smaller than the chips. Pair plain card faces with bordeaux backs in light mode and muted
  slate backs in dark mode. Keep the pattern large enough to avoid moiré at playing size.
- **HUD and dialogs.** Use neutral frosted pills for game information. Give secondary controls
  subtle translucent backgrounds, fine outlines and light icons or text. Keep the seat rotation
  and removal controls circular and consistent with the sound and version buttons. Use light
  shadows above the cards. Keep dialogs matte blue with a fine, light-catching rim and subtle
  dividers. Blur the backdrop lightly so the table remains recognizable.

Keep names optically centered and the same size across states. Folding should bring the cards
together without moving the nameplate. Use an opaque dark blue background and light lettering
for folded names. Keep the raised profile with a subtle blue highlight, a darker lower edge and
a soft dark shadow under the light text. Use short transitions and a gentle light sweep while
a bot is thinking. Respect reduced motion.

## Bot development

Before investigating or changing bot behavior, read the
[Bot Tuning Playbook](scripts/docs/bot-tuning-playbook.md) and
[Bot Tuning Learnings](scripts/docs/bot-tuning-learnings.md). Check previous findings before
revisiting a rejected approach. Treat the [backlog](scripts/docs/bot-tuning-backlog.md) as
a collection of hypotheses for investigation.

- Keep decisions heuristic. Never use hidden opponent cards or post-run equity calculations
  to choose an action during play.
- Prioritize realistic play. Investigate the cause of a poor decision before tuning a threshold.
- Preserve each opponent profile's playing style, even when changing it would improve tournament results.

## Testing and validation

Use the [Testing Guide](scripts/docs/testing.md) to choose between automated tests, engine
batches and browser runs. For strategy comparisons, follow the
[Matchup Experiment Guide](scripts/docs/matchup-experiments.md) and apply the playbook's
acceptance criteria.

## Documentation maintenance

Record transferable findings from accepted and rejected approaches in the learnings.
Follow the playbook's reporting guidance and keep open hypotheses in the backlog.
