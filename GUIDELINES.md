# Poker Guidelines

## Working agreement

- Explain the scope and expected effects before each implementation step and wait for approval.
- The repository owner handles commits and pushes.
- Suggest an English commit title after each completed implementation step.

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
