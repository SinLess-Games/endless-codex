# Security Policy

## Reporting a vulnerability

**Never report a security problem in a public issue, pull request or discussion.** Public reports put every user at risk before a fix exists.

Report it privately through GitHub's advisory form instead:

**https://github.com/SinLess-Games/endless-codex/security/advisories/new**

This is the same private channel linked from the issue template chooser. Only the maintainers can see what you submit there.

## What to include

- The affected component: the Worker API, the web app, the Tauri desktop app, the Tauri mobile app (iOS or Android), or a GitHub Actions workflow
- The affected endpoint, route, file or workflow, plus the commit, branch or release you tested
- Clear steps to reproduce, or a minimal proof of concept
- The impact you expect (for example data exposure, privilege escalation or code execution) and who could exploit it
- Any logs, screenshots or suggested fix that help

Never include real secrets, access tokens or other people's personal data in a report. Use test accounts and redact anything sensitive.

## What to expect

- **Acknowledgement:** within 3 business days of your report.
- **Initial assessment:** within 10 business days, including whether we accept the report and how severe we think it is.
- **Updates:** we will keep you informed in the advisory thread while we investigate and fix the issue.
- **Fix and disclosure:** we aim to fix confirmed critical and high severity issues within 30 days, and others as soon as practical. We publish the advisory once a fix is released.
- **Credit:** we will credit you in the advisory unless you ask us not to.

Please give us a reasonable chance to release a fix before you disclose anything publicly.

## Scope

In scope, for code in this repository:

- The Worker API
- The web app
- The Tauri desktop and mobile apps
- The GitHub Actions workflows and repository automation

Out of scope:

- Vulnerabilities in third-party services or dependencies themselves (please report those upstream; tell us if they affect this project)
- Social engineering, phishing, or physical attacks
- Denial-of-service or load testing
- Automated scanner output with no demonstrated impact

When testing, only use accounts and data you own, and stop as soon as you have confirmed the issue.

## Supported versions

| Version                 | Supported |
| ----------------------- | --------- |
| Latest code on `master` | Yes       |
| Latest release          | Yes       |
| Older releases          | No        |

Security fixes land on `master` and ship in the next release. Please confirm the issue still reproduces on the latest code before reporting.
