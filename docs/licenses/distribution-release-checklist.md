# Distribution licensing release checklist (DRAFT)

Last updated: November 26, 2026.

This is an internal release preparation document, not permission to ship, ingest, or train on any material. No production game-content manifest has been established. The candidate license is a working example, not an adopted release license.

## Source selection and notice assembly

| Source                                                                         | Notice reference                                                                                       | Release treatment                                                                                                  |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| Revised SRD core and matched RTFs (27 supplementary files)                     | [Two-entry notice](../attributions.md#dd-35-revised-system-reference-document-core-sections)           | Candidate baseline; verify actual items and exclusions.                                                            |
| Hypertext 3.5 Razor Boar, Scorpionfolk, Psionic Feats, Psionic Powers Overview | [Nine-entry notice](../attributions.md#the-hypertext-d20-srd-shared-section-15-copyright-notice)       | Candidate alternatives only; use actual selected page versions and full notice.                                    |
| Unearthed Arcana                                                               | [Six-entry notice](../attributions.md#unearthed-arcana)                                                | Conditional catalog source; add exact notice if selected, preserving historical variants and bloodline exclusions. |
| Pathfinder First Edition PRD                                                   | [Consolidated notice](../attributions.md#pathfinder-roleplaying-game-reference-document-first-edition) | Conditional catalog source; hold from candidate license until complete comparison and selected-item review.        |
| Iron Kingdoms Character Guide                                                  | [Working notice](../attributions.md#iron-kingdoms-character-guide-full-metal-fantasy-volume-one)       | Conditional catalog source; hold from candidate license until original notice and item scope checked.              |
| Iron Kingdoms World Guide                                                      | [Working notice](../attributions.md#iron-kingdoms-world-guide-full-metal-fantasy-volume-two)           | Conditional catalog source; improved typography, still requires original-page comparison and item scope review.    |
| Original 3.0 core SRD                                                          | [Provisional credit](../attributions.md#dd-30-system-reference-document-2000-core)                     | Owner-approved for planned use, not cleared for ingestion or distribution.                                         |
| Original 3.0 psionics, direct Monster Manual II, and all other pending sources | [Catalog](../ogl-3x-catalog.md)                                                                        | Exclude until applicable gates are met.                                                                            |

The [candidate 3.5 license](./OGL-3.5-candidate.txt) contains sections 1–14 from the existing OGL reference and the complete nine-entry Hypertext notice from the attribution register, which already contains the two identical Revised SRD entries. It is an example for the core/matched RTF and four alternate-page route only. It does not select a release scope. If no Hypertext pages are used, retain only the actual applicable source notices. If any additional source is used, incorporate its complete exact applicable notice, preserving differences in punctuation, author lists and historical version labels. Do not silently substitute a different SRD version, deduplicate nonidentical credits, or infer rights from upstream credits.

## Release manifest and declarations

Start with the [empty manifest example](./release-content-manifest.example.json). Maintain a source-level record and an item-level designation for every distributed rule, adapted rule, file, asset or excerpt, including exports and API responses where applicable. Record a pinned source snapshot and its hash, exact source locator, OGC and Product Identity decision, modification status, applicable notice and reviewer. Identify actual original OGC separately; include its exact title, copyright date and copyright holder in Section 15 if distributed. Do not invent a holder or grant rights over unspecified original material.

The [proposed declarations](../attributions.md#5-release-specific-notices-and-content-identification) are not effective until the actual manifest and rights-holding entity are confirmed. Preserve third-party license rights notwithstanding proprietary app terms, subscriptions, export limitations or EULA restrictions; review with counsel.

## Required release evidence

- [ ] Select actual game content and supported release channels; pin source versions and exclude held sources.
- [ ] Compare all applicable source notices and OGC/PI declarations against authoritative copies; review counsel-required issues.
- [ ] Identify distributed OGC affirmatively, including covered adaptations; confirm original contributions and copyright owner.
- [ ] Assemble the complete release-specific OGL without altering the license body; compare it with selected source licenses. Include applicable CC BY notices separately if selected.
- [ ] Collect exact third-party software license/copyright/NOTICE files and any required source or offer, including fonts and native dependencies. See [software notices](./software-notices.md).
- [ ] Verify that web, API/export and packaged desktop/mobile copies carrying OGC include the applicable license and notices with each distributed copy; ensure user-facing license access and no conflicting additional restrictions.
- [ ] Verify artifact contents and archive the source manifest, dependency evidence, notice texts, checksums, reviewer and sign-off with the actual release commit.
- [ ] Obtain legal and owner approval before publishing or enabling production ingestion.

No checkbox is marked complete based solely on catalog eligibility or draft assembly.

### Phase 4.6 starter equipment preview

The generated starter inventory uses only generic labels curated in the
repository. It does not reproduce publisher statistics, item descriptions,
prices, or artwork. The original D&D 3.5 import remains a review input,
not a production seed. Before adding third-party mechanics, record the
actual source edition, permitted material, and applicable notice for
each selection. Keep the [Wizards 3.5 SRD reference](https://dnd-support.wizards.com/hc/en-us/articles/360000962623-Dungeons-Dragons-3rd-3-5-and-4th-Edition-Rules-Questions)
and [Paizo's license terms](https://paizo.com/licenses) separate; neither a
legacy Pathfinder source nor an existing upstream credit establishes
permission for a Remaster catalog release.
