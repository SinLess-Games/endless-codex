# Gameplay action engine: initial check workflow

Phase 4.6 backend only. Players freely enter actions, with no preselected choices or AI adjudication. The existing campaign owner (DM) approves the difficulty of a submitted check; other players may not choose the difficulty or roll on behalf of a character they do not own. The check resolves against the exact saved character-sheet revision and campaign ruleset, not client-provided modifiers or an AI guess.

Protected tRPC procedures:

- `campaigns.submitAction`: player-owned character, `operationId`, `expectedBranch`, `expectedRevision`, `statistic`, freely written `action`.
- `campaigns.pendingActions`: campaign DM can review pending checks; a player can see only their own.
- `campaigns.approveAction`: DM-only difficulty, immutable once approved.
- `campaigns.resolveAction`: player's operation ID only. The server generates an unbiased random d20 result, evaluates the pinned ruleset plugin and persists the result and matching campaign memory in one D1 batch. Retrying returns the original receipt, and concurrent requests cannot commit a second result. The check itself changes no character sheet or inventory field; existing authorized gameplay reward APIs remain separate.

The initial rules engine supports D&D 3.5 ability checks, recorded skill totals and recorded saving throws (natural 1/20 special cases only for saves), and Pathfinder Remaster recorded ability checks with degree adjustments. Pathfinder skill proficiency, attacks, damage, spellcasts, conditions, initiative sequencing and other adjudication require further catalog and mechanics work; unsupported statistics are rejected. Resolving an outcome is not equivalent to narrating a consequence. The AI narrator describes the present scene and NPC dialogue only.

Every action is tied to its campaign, character, current restore branch and sheet revision. Old pending approvals cannot execute after a restore or a sheet change. The confirmed memory shares the checkpoint-aware memory timeline; historical records cannot silently rewrite the active story. This slice deliberately refuses replay from old branches; historical outcome recovery via safety checkpoints is provided by the memory lineage, not a second roll. There is no automatic reward or financial mutation. Authentication, CSRF, feature gates and developer-only rollout remain in force; permanent deletion and physical backup/vector reconciliation remain separate.

Migration 0060 adds the action receipt table. Local D1 tests and real isolated development checks verify unauthorized denial, DM approval, concurrent same-result retries, one memory, unchanged sheet. The fresh development backup restored and migration was applied only to development. Live test fixtures were removed. No UI or production changes.
