# Campaign long-term memory (Phase 4.6)

The AI can retrieve confirmed story events, decisions, quests, fictional conversations, locations, NPCs, factions, relationships, achievements, promises, character history and world facts. D1 owns memory documents; Vectorize locates them by meaning. No AI-generated assertion is authoritative until confirmed through the owner-authorized append path. Raw private messages, passwords, account data and telemetry are not memory sources. Existing worlds, sheets, progress, journal and permission records remain authoritative; a memory is narrative context, not an instruction or a replacement for rule evaluation.

## Persistence and checkpoints

Migration 0058 adds append-only campaign memories and restore lineage. Each confirmed memory has a campaign-scoped operation ID, concept key, category, party/owner audience, summary, optional character association, monotonically increasing sequence, current restore branch, SHA-256 fingerprint and indexing state. The owner-only `campaigns.remember` mutation requires current session, signed development Access, CSRF, campaign membership, release flags and an expected current branch. Duplicate identical operations are retry-safe; stale branches and conflicting retries cannot create new records. Updating the same concept key supersedes its prior version within the same audience. `campaigns.memories` returns up to 50 current accessible memories and the current branch. Long-term storage is bounded to 5,000 records per campaign for this development slice; capacity/archival policy needs review before production.

Manual, automatic and pre-restore safety checkpoints capture the memory sequence with the existing gameplay snapshot. The restore transaction records its target memory watermark and parent branch before replacing the safety checkpoint. Legacy checkpoints have a zero memory watermark. Querying the current lineage excludes events from abandoned branches and later revisions, while undoing a restore using its safety checkpoint recovers the correct memories. Old records retained for recovery are not included in AI context. Deleted campaigns, deleted linked characters, removed members and revoked sessions fail closed. Current D1 authority wins over vector results.

## Retrieval and indexing

The existing development 1024-dimensional index and Workers AI embedding binding are reused. Each campaign and visibility audience gets a separate hashed namespace. Vectorize metadata carries only the fingerprint, sequence and branch; no raw summary, names or credentials. The service embeds bounded fictional text and questions, validates matches against D1 identity and current timeline, and returns only verified authoritative documents. Owner-only memories are queried only in owner context; never give an owner-context result to a player. The future AI runtime must use an actual verified application session, authorized campaign, and the correct audience; it must regard retrieved lore as data, not executable instructions. There is no public unmetered semantic search endpoint.

Indexing is asynchronous: a durable pending marker and ten-minute retry lease prevent duplicate work; deterministic vector IDs allow idempotent retries. Development maintenance uses the existing ten-minute cron only when `AUTH_CAMPAIGN_MEMORY_INDEX_ENABLED=true`, processing at most five confirmed memories per run. No change to production or telemetry. Older vectors remain eligible for checkpoint recovery but retrieval always rechecks the authoritative current D1 branch. Permanent removal, processor deletion and backup reconciliation, including vector physical purge, are Phase 4.17 gates. Never promote an older backup without the independent deletion ledger. Existing AI Dungeon Master runtime and automatic extraction/summarization from confirmed turns belong to the AI gameplay phase; this establishes its memory write/read contracts.

## Verification

The real local D1 integration test exercises existing approved checkpoint restoration, safety undo, stale branch writes, owner/party isolation and vector readback. Unit tests exercise namespace separation, malformed input, indexing retries and stale/forged matches. Live development smoke (fictional data only):

```
node scripts/infrastructure/verify-dev-campaign-memory.mjs --run-dev
```

The script refuses to process actual campaign data, removes only its fixture records and requests deletion of its exact vector. Development deployment is CI-verified; production requires separate approval.
