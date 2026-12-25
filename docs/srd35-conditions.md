# D&D 3.5 status conditions

The complete 38-entry core condition list comes from the pinned Revised SRD Abilities and Conditions source (original RTF and converted Markdown verified by Git object hash). The importer publishes metadata and exact references into development D1 and Vectorize. The rules engine owns calculations; reference text is never executed.

The server derives dead, dying, stable, disabled, staggered, unconscious and ability-damage/drain status from recorded health and ability data. Condition aggregation applies the strongest fear/fatigue category, separately stacking reviewed sickened and entangled effects. Effective ability scores, AC, skill and save penalties, initiative, movement percentage, attack/damage modifiers, prone target defenses and blinded attacker concealment checks are reflected in actual checks. Conditions blocking action prevent the implemented skill, attack and spell commands. Deafened verbal spells and entangled concentration use server rolls and spend the slot on failure. Sight-dependent, forced-action, incorporeal and other incompletely represented combat cases are refused rather than guessed.

The protected DM `campaign.setCondition` command adds/removes conditions using the current branch, exact sheet revision, and current encounter version when active. Round-based conditions expire through encounter advancement, permanent ones require removal. Repeated fatigue escalates to exhaustion; confirmed rest transitions exhausted to fatigued and removes fatigue after sufficient hours. Ordinary player sheet saves cannot forge or delete condition records. The round-transition batch performs a single dying percentile stabilization check per eligible participant per round (10% stabilization; otherwise one HP lost), preserves held or stable records, and refuses stale transitions. All condition state resides in the existing checkpointed sheet. No additive migration.

Not all 38 entries have complete executable special mechanics: involuntary movement, confusion target selection, flight/swimming consequences, grappling, invisibility/incorporeal interactions, disabled strenuous action damage, full negative-level resource/24-hour rules, hourly recovery, death/resurrection, poison and disease remain separately adjudicated. Combat action economy and spell-by-spell condition definitions remain follow-ups. Production and UI untouched.

## Fictional afflictions and advanced combat

The protected GM affliction operation records game-only poison and disease
profiles using bounded dice and DCs, validates the exact encounter or in-game
day, and stores the pending secondary save or incubation check in the
checkpointed character sheet. It accepts no real-world substance data.
Poison secondary saves resolve on the encounter round clock and carry remaining
rounds across encounter boundaries. Disease checks use consecutive game days,
reset recovery progress after a failure, and remove the condition after two
consecutive successful saves. GM-confirmed cures remove the affliction but do
not silently heal existing ability damage. Ordinary player edits cannot change
the managed affliction state. Individual disease exceptions, Heal-based
treatment bonuses and spell-specific cures remain manual.

Full attacks support one recorded melee or ranged attack profile with up to four
iterative bonuses calculated from recorded BAB. The entire sequence uses one
atomic standard-action receipt, with separate roll results and sequential HP
updates. Power Attack checks the recorded feat, Strength and BAB, and applies
the reviewed handedness-specific modifier. Improved Trip checks touch AC and
opposed game statistics, applies prone on success and supports an optional
follow-up attack in the same receipt; failed opposed checks flag the manual
counter-resolution. Reach/position, opportunity reactions, grapple, other
maneuvers and full combat action economy remain separate work. Character
advancement is intentionally deferred.

The reviewed game coup de grace operation checks a helpless target, consumes the
encounter action lane and records automatic critical damage and a server-owned
Fortitude save. Opportunity reactions, ranged exceptions and unsupported
critical immunities remain manual.
