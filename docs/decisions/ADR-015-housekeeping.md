# ADR-015: Repository housekeeping automation

**Status:** Accepted. The master ruleset file is a draft and is not applied.

## Context

Issue forms, labels, reviewers, milestones, and dependency updates were not defined in the repo. The repository is private and forking is disabled, so a workflow can use `pull_request` and must not use `pull_request_target`. Verification of this branch stays in `.github/workflows/phase-2-checks.yml`, which this decision does not replace.

## Decision

Store housekeeping config under `.github/` and run it from `.github/workflows/housekeeping.yml`.

- Six issue forms plus `config.yml` live in `.github/ISSUE_TEMPLATE/`. `CONTRIBUTING.md` says blank issues are off.
- `labels.yml`, `milestones.yml`, `labeler.yml`, and `auto-assign.yml` are the sources for label sync, milestone sync, path labels, and assignee or reviewer assignment. `CODEOWNERS` requests review from @Sinless777. The last matching pattern wins.
- `renovate.json5` extends `helpers:pinGitHubActionDigests`, disables automerge, and caps ordinary PRs (`prConcurrentLimit` 5). Vulnerability alerts bypass that cap and the Monday schedule, and they still do not automerge.
- The workflow sets top-level `permissions: {}` and grants write only on the jobs that change issues, pull requests, or labels. Every `uses:` step is pinned to a commit SHA. Event data is read through the `github-script` context object. The workflow uses `GITHUB_TOKEN` only and does not check out pull request code to execute it. The `require-linked-issue` job fails a pull request that does not link an issue, unless a maintainer adds the `no-issue` label.
- `.github/rulesets/master-protection.json` is a draft ruleset for `master`. `.github/rulesets/README.md` states that it is not applied. Applying it means deleting the `_comment` field and creating the ruleset in GitHub. This commit does not call that API.

## Consequences

Label sync, assignment, and the linked-issue check run only after this workflow is on the default branch and GitHub Actions can execute. The draft ruleset changes nothing until Tim applies it. Renovate opens update PRs and does not merge them. `phase-2-checks.yml` remains a separate workflow and is outside this automation.

## Implementation scope

The housekeeping files are added with this change. The ruleset is not applied. No labels, milestones, or branch protection are changed by the commit itself.
