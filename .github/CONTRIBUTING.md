# Contributing to Endless Codex

Thanks for helping build Endless Codex, an AI-driven text RPG for web, desktop and mobile. It's built with Tauri, Vite and React, plus a Cloudflare Worker API.

## Before you start

- Read `README.md`, `AGENTS.md` and the docs and ADRs in `docs/`.
- Use the pinned toolchains: Node.js 22 from `.nvmrc` (`engines.node` in `package.json`), pnpm 10.34.9 from `package.json` (`packageManager` and `engines.pnpm`), and Rust 1.90 from `rust-toolchain.toml`. Install dependencies with `pnpm install`.
- Before you open a PR, run the checks listed in the PR template: `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm test:coverage` and `pnpm build`. Also run the applicable Worker, browser and native checks in [quality gates](../docs/operations/quality-gates.md).

## Opening issues

Open every issue with one of the issue forms. Blank issues are turned off.

| Form                | Use it for                                                                                                   |
| ------------------- | ------------------------------------------------------------------------------------------------------------ |
| `bug_report`        | Something is broken or behaves differently than documented                                                   |
| `feature_request`   | A new feature or an improvement to an existing one                                                           |
| `ai_dungeon_master` | AI Dungeon Master behavior, prompts, narration or rulings                                                    |
| `game_content`      | Rules, spells, monsters, items, settings and other game data                                                 |
| `documentation`     | Missing, wrong or unclear docs                                                                               |
| `accessibility`     | Anything that makes the game harder to use with assistive tech, keyboard, screen readers, contrast or motion |

- Search open and closed issues first so you don't file a duplicate.
- Fill in every required field. The form adds the starting labels for you.
- **Never report a security problem in an issue, discussion or PR.** Follow [`SECURITY.md`](SECURITY.md) and use a private security advisory instead.
- Game content must be original or properly licensed. Open Game License material needs its Section 15 attribution and must not use Wizards of the Coast Product Identity.

## Branches

- Branch from `master`.
- Name the branch `<type>/<issue number>-<short-name>`, for example:
  - `feat/123-character-sheet`
  - `fix/123-inventory-weight`
  - `docs/123-api-guide`
  - `chore/123-bump-tooling`
  - `ci/123-cache-pnpm`
- The type should match the conventional commit type of the change.

## Commits

Use [Conventional Commits](https://www.conventionalcommits.org/):

```text
<type>(<optional scope>): <short summary>
```

- Types: `feat`, `fix`, `docs`, `chore`, `ci`, `refactor`, `test`, `perf`, `build`, `style` and `revert`.
- Add a scope when it helps, usually the area, such as `feat(trpc): add campaign list query` or `fix(auth): reject expired sessions`.
- Write the summary in the imperative, in lowercase, with no trailing period.
- Mark breaking changes with `!` after the type or scope, or with a `BREAKING CHANGE:` footer.

### Local commit hooks

Run `pnpm install`, then `git config --local core.hooksPath .githooks` once per clone.
If you already use custom hooks, integrate these scripts with them instead of replacing
the existing hooks path.

Pre-commit checks staged lines for whitespace errors and conflict markers. It never
reformats files or changes the index; run `pnpm format:check` and `pnpm lint` separately.
Commit-msg validates the commit subject and optional body/footer with Commitlint.
Keep the optional scope lowercase and hyphenated (up to 32 characters), the header
within 100 characters, and body/footer lines within 100 characters. Leave a blank
line before a body or footer. Git-generated merge/revert messages and autosquash
fixups keep Commitlint's default exceptions. CI checks the commits introduced by
each PR and its proposed squash title; the title does not get those exceptions.
Neither check lints or rewrites the base branch's existing history.

Preview a message without committing:

```sh
printf '%s\n' 'feat(auth): add passkey enrollment' | pnpm lint:commit
```

## Opening pull requests

1. Push your branch and open a PR into `master`. Draft PRs are welcome for early feedback.
2. Fill in the PR template ([`pull_request_template.md`](pull_request_template.md)): scope, the verification checklist and notes. Only tick a check once you have actually run it.
3. Link an issue (see [Linked issues](#linked-issues)).
4. Make sure the PR title is a conventional commit subject, because it becomes the squash commit message.
5. Keep the PR focused on one issue. Split unrelated changes into separate PRs.

Rules for every PR:

- **Never force-push** a branch someone else may have pulled, and never force-push after review has started. Push new commits instead. They are squashed at merge anyway.
- All required checks must pass, and every review conversation must be resolved.
- **PRs are squash-merged by Tim only.** Contributors, reviewers and bots never merge.
- Don't bump dependencies by hand in a feature PR unless the change needs it. Renovate handles routine updates, and security updates bypass its PR limits.
- Renovate opens grouped updates Monday mornings (America/Denver), max 5 open.

## Linked issues

Every PR must reference an issue in its description:

- `Closes #123` closes the issue when the PR is merged. `Fixes #123` and `Resolves #123` work the same way.
- `Related to #123` links the issue without closing it.

The **`require-linked-issue`** check fails if neither is present. For a trivial change that has no issue, such as a typo fix, a maintainer can add the **`no-issue`** label to skip the check.

## Labels

Labels are defined in [`labels.yml`](labels.yml) and synced to the repository automatically. Don't create labels by hand. Instead, add them to that file in a PR.

### Base labels

| Group        | Labels                             | Who applies them                                                                |
| ------------ | ---------------------------------- | ------------------------------------------------------------------------------- |
| Type         | `bug`, `enhancement`, `hotfix`     | The issue form, or you                                                          |
| Priority     | `priority high`, `priority low`    | Maintainers during triage                                                       |
| Community    | `good first issue`, `help wanted`  | Maintainers                                                                     |
| Platform     | `web`, `desktop`, `iOS`, `Android` | Automatic on PRs, by changed paths                                              |
| Process      | `no-issue`                         | Maintainers only, to skip the linked-issue check                                |
| Housekeeping | `stale`, `pinned`                  | The stale workflow adds `stale`. Maintainers add `pinned` to keep an item open. |

Only use `hotfix` for an urgent fix to production or a release. The stale workflow adds `stale` after a quiet period and closes the item if it stays quiet. Comment, push a commit, or remove `stale` to keep it open. `pinned`, `priority high`, `hotfix`, and `area: security` never go stale. Issues labeled `good first issue` or `help wanted` never go stale. Draft pull requests and anything with a milestone are left alone.

### Area labels

There are 17 area labels, applied to PRs automatically by [`labeler.yml`](labeler.yml) based on the files a PR changes:

`area: api`, `area: trpc`, `area: auth`, `area: campaigns`, `area: characters`, `area: inventory`, `area: dungeon-master`, `area: settings`, `area: security`, `area: errors`, `area: observability`, `area: shared`, `area: ui-components`, `area: tests`, `area: ci`, `area: tooling`, `area: docs`

A PR can have several area labels. You can add area labels to issues yourself to help triage. If a PR gets the wrong area label, fix the path rules in `labeler.yml` rather than removing the label by hand each time.

## Milestones

- Milestones are defined in [`milestones.yml`](milestones.yml) and synced automatically. Milestones that are missing from the file are never deleted.
- Open issues and PRs without a milestone are assigned one by the `assign_by_label` rules in that file. The first matching rule wins.
- **Label-based assignment never overrides a manual milestone.** If a maintainer sets a milestone by hand, it stays.
- To add or change a milestone or its rules, edit `milestones.yml` in a PR.

## Reviews and assignment

Assignees and reviewers are set automatically from [`auto-assign.yml`](auto-assign.yml) when an issue or PR is opened. Respond to review comments with new commits, not a force-push.

CODEOWNERS (`.github/CODEOWNERS`) auto-requests review from @Sinless777.

## Security

See [`SECURITY.md`](SECURITY.md). Never commit secrets, tokens or real user data, and never paste them into issues or PRs.
