# Generic class entities

Classes and subclasses share an original versioned d20 definition. D1 remains
authoritative; Vectorize stores identity, revision, fingerprint, class category
and maximum class level, plus semantic terms. All references must match the
exact edition and revision. A search match does not execute rules.

- **Identity:** base, prestige, alternate, archetype, subclass, NPC or epic;
  optional parent class and class-level cap (up to 200).
- **Eligibility:** ability thresholds, character or class level, statistic and
  skill-rank minimums, exact feat/feature references, alignment and
  ruleset-specific requirements.
- **Foundation:** hit die or fixed HP per level, key abilities, class skills,
  starting proficiencies, skill-point budget and named statistic progressions.
- **Level records:** ordered unique class levels with exact grants, typed grants,
  effects, statistics, limited-use resources, spell slots and selectable options.
- **Casting:** tradition, key ability, mode, maximum spell rank, referenced
  list and ruleset progression selector.
- **Versioning:** optional fields preserve existing reference-only definitions.
  The reviewed marker is descriptive; plugins must still validate mechanics.
  Arbitrary extension JSON and named selectors never execute as code.

Examples: D&D 3.5 can use base attack and good/poor saving throw progressions,
while Pathfinder can use proficiency grants and class feat selections. These
remain independent. No class content, automatic advancement or UI is added
by the schema itself. The next task is importing licensed class definitions
and reviewing exact executable mechanics.
