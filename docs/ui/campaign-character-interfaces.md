# Phase 3.8: Campaign and character interface foundation

## Preview

Run `pnpm exec vite --config scripts/ui/preview.config.mts`, then open:

- Campaigns: `http://localhost:5174/?preview=shell#/player/campaigns`
- Characters: `http://localhost:5174/?preview=shell#/player/characters`
- Story and dockable sheets: `http://localhost:5174/?preview=shell#/player/story`

This is a loopback-only, non-playable UI fixture. No identity, account, AI provider, rules engine, backend storage or licensed game content is loaded. Records and artwork are temporary and reset on reload.

## Campaign library and editor

The library supports multiple campaigns (30 preview records maximum), name search and sorting, Game Master mode and archive filters, cover artwork, campaign details and roster. Quick Start and Advanced use the same strict schema; existing campaign editing exposes all configuration fields irrespective of the original creation mode. Advanced fields include world and story premise, human/AI/assisted GM preference, solo/party/hybrid control, narrative/tactical/hybrid combat, provisional difficulty, house rules, GM instructions, narrative boundaries and six content preference overrides (inherit/avoid/fade/standard). These are unexecuted preferences, not rules or safety-policy overrides. Assisted mode retains human authority as an intended behavior. Review displays the draft configuration and artwork before saving.

The game system is an immutable fixture selection until a real, approved ruleset adapter is available. Neither changing a system nor migrating a character between campaigns is authorized. Cancel leaves the existing record unchanged. Archive/restore requires confirmation and retains related records; characters in archived campaigns are inactive until their parent is restored, independently archived characters remain archived.

## Character creation, editing and sheet

Guided and manual creation expose a validated original schema; optional explorer, scholar and guardian starting examples populate illustrative attributes without changing identity or campaign. The examples are design proposals, not rules or character classes. AI generation is visibly unavailable, never faked. The selected campaign is mandatory and cannot change during editing. Each record has one campaign and stable ID. Unknown or inactive records reject writes. Character name, concept, four example attributes (integers 1–20), six example skills (integers 0–10), biography and bounded sheet notes are editable. A separate review step shows the complete draft.

The sheet resolves the matching campaign's registered system descriptor and fails closed for an unknown or missing definition. Ten sections: attributes, biography, skills, abilities, combat, equipment, spells, relationships, progression and conditions. Combat/resources, feats, spellbook and equipment are descriptive drafts, not functional mechanics. The same sheet appears in the library dialog and Story dock panel. Export produces explicitly non-playable, versioned JSON (no artwork or server credentials); no import, cross-campaign sharing or server save is implied. No custom formulas or layout designer.

Covers and portraits use the existing bounded static PNG decoder and re-encoder (384 KiB, maximum 1600 pixels per dimension); save/navigation wait for artwork processing and removal affects only the local draft until confirmed. The preview permits up to 60 characters. No remote uploads or local game persistence. Field validation, review focus, keyboard operation, theme/tooltip inheritance and responsive dialogs are part of the UI foundation.

## Remaining service and content gates

The repository's SRD licensing notes and distribution checklist do not approve ingestion or release of a specific ruleset. Real D&D 3.0/3.5 or other system descriptors, source provenance, rule validation, derived statistics, authoritative character creation and AI-generated drafts require the relevant content/domain phases. Likewise, identity, authenticated CRUD, permissions, soft-deletion policy and media storage require the backend integration. No public or production player routes are enabled. The 3.8 local interface foundation is distinct from complete playable ruleset support.
