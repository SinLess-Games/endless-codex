# D&D 3.5 XP progression

The campaign's exact ruleset pin selects a deterministic progression plugin.
The original calculation is **minimum XP = 500 × level × (level − 1)**.
Levels 1–20 match standard mathematical thresholds; levels 21–200 are the
owner-approved Endless Codex extension, not a claim that the SRD publishes
a level-200 table. No sourcebook table text is copied.

| Level | Minimum XP |
| ----- | ---------: |
| 1     |          0 |
| 2     |      1,000 |
| 5     |     10,000 |
| 10    |     45,000 |
| 20    |    190,000 |
| 50    |  1,225,000 |
| 100   |  4,950,000 |
| 150   | 11,175,000 |
| 200   | 19,900,000 |

The protected experienceTable API returns every threshold, cost to the next
level, eligible level, current XP, XP remaining and capped status from the
authorized saved character. Evaluation statistics expose the same thresholds.
The existing XP ledger remains authoritative. No automatic class choice, level
change, hit points, skills, feats, or spell slots are granted. Recorded class
levels plus racial hit dice and level adjustment determine the current
effective-level XP spending floor; unknown editions fail closed.
