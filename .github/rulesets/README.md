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
