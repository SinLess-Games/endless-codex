# Generic D20 entities and verified AI retrieval

Phase 4.6 backend only. The reusable entity schema has 26 discriminated types: character sheet, equipment, weapon, armor, magic item, consumable, race, ancestry, heritage, background, class, subclass, skill, feat, feature, spell, power, condition, creature, template, language, proficiency, deity, domain, damage type and currency. Owned inventory instances have a separate schema for quantity, charges and equipped slots. Core fields describe data, not rules; version-pinned plugins own validation and adjudication. Extensions are bounded JSON, not executable expressions.

Every definition has a required metadata envelope (visibility, tags, source key, locator, license, attribution key), schema version, exact ruleset identity, kind, entity ID and immutable revision. Private character and owned item instances may not enter the reference catalog or Vectorize. The protected `characters.entity` API projects authoritative existing D&D 3.5 and Pathfinder character records, including their original sheet payload. No duplicate inventory or character persistence, no checkpoint format modification, no invented resolution of legacy IDs.

Migration 0057 adds `d20_catalog_entities`, a separate D1 table for reviewed public reference definitions. Composite identity includes the ruleset system, ruleset and sheet versions, kind, ID and revision. A canonical SHA-256 fingerprint binds the entire entity including metadata and source. Publishing the same revision is idempotent; different content with an identical revision is refused. A new revision becomes current; an old vector cannot override it. Historical revisions remain addressable by the generic in-memory catalog, not returned by current-revision semantic retrieval.

The internal AI retrieval service `entitySearchFromEnv` uses the existing development Vectorize index and 1024-dimensional Workers AI model but a separate `d20-catalog-v1` namespace. Operator publication writes D1 before vector upsert; index failure can be retried without changing the record. Search considers bounded candidates only, uses the authenticated campaign's trusted exact pin, verifies vector metadata including its fingerprint against the latest D1 record, rehashes the authoritative parsed document, rejects missing/stale/forged/incompatible/private results, and returns only verified D1 content. Vectorize is a locator, never a rules database. The future AI runtime must supply an authorized campaign pin and a non-private rules query; no public inference endpoint or AI action execution introduced. The separate plugin metadata namespace remains intact.

No publisher material has been seeded. Source licensing review is required for each reference definition before publication. The isolated development smoke command below publishes only a synthetic original entity and removes its exact database row and vector after verification:

```
node scripts/infrastructure/verify-dev-d20-catalog.mjs --run-dev
```

Ordinary CI uses local D1 and mocked Vectorize/embedding bindings. Production deployment remains separately gated. No telemetry, UI modification or production data change.
