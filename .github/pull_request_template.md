## Linked issue

<!--
Required. Replace <number> with the issue this PR resolves, for example "Closes #12".
If this PR intentionally has no issue, delete the line and add the `no-issue` label.
The require-linked-issue check fails without one of the two.
-->

Closes #<number>

## Scope

<!-- What does this change, and what is explicitly out of scope? -->

## Verification

Confirm these have actually been run, not only planned:

- [ ] `pnpm typecheck`
- [ ] `pnpm lint`
- [ ] `pnpm format:check`
- [ ] `pnpm test:coverage`
- [ ] `pnpm build`
- [ ] `pnpm test:worker`
- [ ] `pnpm test:browser` (with Playwright prerequisites)
- [ ] `pnpm test:native` (with native prerequisites)
- [ ] Review dependency audit, verified-secret scan and latest-head CI
- [ ] `pnpm exec wrangler deploy --dry-run`
- [ ] If Wrangler bindings changed: `pnpm cf:typegen` was run and `worker-configuration.d.ts` is committed

## Notes

- Target branch is `master`.
- Use a conventional commit subject and PR title (for example `feat:`, `fix:`, `ci:`, `docs:`).
- Do not merge until the checks above have been run.
- No production deployment, DNS, or live infrastructure changes unless the exact change has been approved.

## Labels and milestone

<!--
Path-based area and platform labels are applied automatically, and a milestone is set from those labels when the PR has none.
Add bug, enhancement, hotfix or priority labels if they are not already present.
An auto-linked block may be added below with "Closes" or "Related to" lines from the branch name and #references.
-->
