# Rulesets (drafts, NOT applied)

`master-protection.json` is a draft repository ruleset for `master`. It is **not applied**. Branch protection is a repository setting that only Tim changes.

What it would enforce on `master`:

- Pull requests required, 0 approvals, all review conversations resolved
- Strict required status checks (branch must be up to date):
  - `Typecheck, lint, tests and Worker dry run` (job `verify` in `.github/workflows/phase-2-checks.yml`)
  - `security-scan` (`.github/workflows/housekeeping.yml`)
  - `require-linked-issue` (`.github/workflows/housekeeping.yml`)
- No force pushes, no branch deletion, linear history (squash or rebase merges only)

To apply: remove the `_comment` field, then import it under Settings > Rules > Rulesets, or `POST /repos/SinLess-Games/endless-codex/rulesets`. Required checks only pass once GitHub Actions can run (billing).

`release-tags.json` is a fail-closed draft only. Creation, replacement, and deletion of
version tags are blocked until Tim reviews and configures an explicit, narrowly scoped
release-creation bypass. Prefer separate immutable update/deletion rules with no bypass
actors when activating tag creation. Do not apply the draft blindly or create a release
tag to test it. This private organization repository currently returns HTTP 403 for the
rulesets API. A repository ruleset is not a production environment approval.
