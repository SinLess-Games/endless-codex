# Ruleset plugin metadata search (Phase 4.6)

The versioned manifest in `src/shared/rules-engine/plugin-catalog.json` describes the installed adapters, their implemented calculations, known limitations, source references and content scope. Its exact system, ruleset version and sheet version must match the registry. This is implementation metadata, not a rules corpus or legal approval to index sourcebooks. Character sheets, campaigns and permissions remain authoritative in D1; similarity search never selects or modifies a campaign's pinned ruleset.

## Development index

Reuse the existing `endless-codex-dev-embeddings` Vectorize V2 index (1024 dimensions, cosine), with namespace `ruleset-plugins-v1`. Workers AI uses `@cf/baai/bge-large-en-v1.5` with mean pooling for both documents and queries. Per [model documentation](https://developers.cloudflare.com/workers-ai/models/bge-large-en-v1.5/), input limit is 512 tokens; the current two compact documents fit and queries are bounded to 500 characters. [Vectorize limits](https://developers.cloudflare.com/vectorize/platform/limits/) and [pricing](https://developers.cloudflare.com/vectorize/platform/pricing/) apply; use the existing allocation, no plan changes or new resources. Inference uses the existing account allocation; public metered search and AI cost controls remain Phase 4.14 gates.

Each document has a SHA-256 ID derived from its canonical serialized metadata. Repeated upserts of unchanged records are idempotent. When metadata changes, the new ID supersedes the old one; stale or removed IDs are not returned even before maintenance removes them. Index mutations are asynchronous. The service verifies exact installed version and digest against the checked-in manifest rather than trusting remote metadata. Query returns only known metadata and similarity scores with at most ten matches. No stored sheets, private campaign information, telemetry, credentials or unlicensed text may enter this namespace. No network calls occur in the deterministic rules engine.

## Operator workflow

After approving a manifest change, run from the checkout with an authorized development Cloudflare session:

```sh
node scripts/infrastructure/seed-dev-ruleset-plugins.mjs --run-dev
node scripts/infrastructure/seed-dev-ruleset-plugins.mjs --verify-dev
```

These explicitly use development bindings and official Wrangler remote proxy; no CI inference calls or external secrets. The script waits for asynchronous indexing and verifies real semantic ranking, exact Pathfinder filtering and unknown-version rejection. A metadata change should be indexed before releasing the corresponding adapter. Superseded plugin vectors may be removed by a separately scoped maintenance operation after verification; never clear the shared index or other namespaces. The future AI runtime calls `searchRulesetPlugins(env, query, pin)`, using a bounded, non-private rules lookup; the trusted campaign pin must come from authorized state. There is intentionally no unauthenticated or unmetered HTTP endpoint. Actual AI Dungeon Master integration remains a later phase. Production has no new bindings or indexed content.

Development verification: two vectors accepted by live Cloudflare and read back successfully; both real model queries and exact version isolation passed. Unit tests mock inference/index bindings; the Worker build and dry-run independently confirm development-only resource isolation.
