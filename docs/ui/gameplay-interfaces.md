# Phase 3.9: Gameplay, inventory and combat interface foundation

Run `pnpm exec vite --config scripts/ui/preview.config.mts` and open `http://localhost:5174/?preview=shell#/player/story`. Create a temporary campaign and character in the corresponding libraries, choose the campaign in Story, and open registered panels through the command palette. Inventory and Journal also have direct player preview routes. This is an isolated, non-playable UI sandbox: no network calls, game saves, AI, real rules, payments or authoritative results.

## Narrative and party

The composer supports freeform, suggested and typed mechanical action drafts, actor selection, bold/italic/plain passages and bounded inline references to the current campaign's active characters or original example item definitions. Voice remains visibly unavailable with text alternatives. The strict action and rich-span schemas reject unknown keys, arbitrary HTML and unsupported reference kinds; React renders text, not injected markup. References are resolved against the current scope and show an unavailable state if missing. Recorded actions explicitly lack server acknowledgment; no save is asserted. No AI-generated suggestions, Markdown parser, remote media or executable formulas are included.

Solo, party and hybrid control preferences, selected actor and draft AI delegation are shared across panels in the current campaign. They do not confer permissions or invoke an AI.

## Dice

Local non-authoritative rolls use bounded count (1–10) and d4/d6/d8/d10/d12/d20/d100. Instant text is always available. The 3D presentation projects actual convex polyhedral meshes into SVG with a short rotation; percentile dice use two ten-sided meshes. Material and color are selectable. The numeric result is displayed separately and recorded before any animation; no physical simulation, numbered-face landing, sound, paid cosmetics or hidden DM rolls. System and personal reduced-motion preferences disable rotation. No additional rendering dependency.

## Inventory

Grid, list and equipment presentations share temporary campaign inventory. Five original example item definitions, search, sorting, stack quantities, split/merge, logical pack/container/party movement, equipment-slot compatibility, comparison, example weight and manually entered preview currency. The schema limits 40 stacks, 99 items per stack, and one compatible item per hand/body slot. These are presentation constraints, not character encumbrance or a game economy. Accessible buttons and selects are the primary manipulation path. Actual ownership, nested containers, real capacity and rules-specific slots remain domain work.

## Combat

Narrative, tactical and hybrid presentations operate on the same temporary encounter. Initialize from the active campaign roster plus an original training marker, edit example initiative and resources, sort initiative, advance turns/rounds, select grid squares and place tokens, record action intentions, end encounter. No damage, movement or attack resolution, rules-based legality, hidden data or AI. Range, area of effect, fog of war, line of sight and GM authority remain server/domain concerns; map editor is explicitly deferred.

## History

Five views: transcript (bounded recent 30 entries with search/bookmarks), manually editable campaign summary, draft quest records/status/notes, temporary personal notes, and timestamped timeline. JSON export is labeled temporary preview data. No actual AI summaries, comprehensive transcript, secret DM records, rollback or offline game saving.

Campaign state is stored only in React memory and partitioned by selected campaign ID, with a separate no-campaign sandbox. It resets on page reload. Unknown or archived character references cannot resolve to active actors. No authenticated permissions or account cache exists. Actual gameplay, signed results, server-confirmed saves and network failure recovery require the later integration phases.

## Acceptance

Local tests cover strict schemas, inventory quantity conservation and equipment rules, initiative ordering and turn/round changes, rich-text rejection, all polyhedral face counts and independent result generation. The browser suite exercises the integrated panel paths, local campaign separation and existing player/public regressions. Production must continue excluding all isolated gameplay fixtures. Final device and accessibility review, licensed rule integration, voice/media, optional cinematic celebrations, and live service authorization remain open.
