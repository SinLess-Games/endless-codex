# D&D 3.5 crafting backend

Pinned 3.5 ruleset revision 1. SRD OGL source: Magic Items I (creation),
Magic Items II–VI (specific recipes), Skills I (Craft) and core spell lists.
Attribution remains in the repository's revised SRD OGL notice.

- The campaign DM authorizes each in-game work period. The server handles
  currency (copper, silver, gold, platinum), XP and daily spell slots atomically.
- Magic projects reserve costs at start; each subsequent day expends the exact
  prepared or known prerequisite spells. One workday per character, one active
  project by default. An eligible Artificer can maintain two parallel projects
  but cannot double-book a workday. Canceling loses paid materials and XP.
- Recipes are immutable catalog revisions with explicit prices, prerequisites,
  charge counts and item-creation feats. The project is checkpointed in the
  character sheet, and ordinary sheet updates cannot alter it.
- Mundane crafting charges one third of cost in materials, computes day/week
  progress, and requires replacement materials after failing by five or more.
  Masterwork products have a separate quality component at DC 20. The DM
  confirms ordinary contextual difficulties and tools.
- Weapon, armor and shield enchantment pricing supports enhancement bonuses,
  bonus-equivalent properties and approved flat prices. The quote is a pricing
  guide only; it does not grant arbitrary unreviewed abilities or change an
  inventory item. The approved catalog includes plain +1 through +5 equipment.
  An owned masterwork or plain enchanted item can be upgraded to the higher
  reviewed definition, charging only incremental enchantment cost. Completion
  atomically replaces its catalog ID without minting another inventory row.
- Endless Codex extension: a non-artifact owned wondrous or other standard magical item may receive any number of additional reviewed wondrous powers. Each addition costs 150% of the added ability’s market-value basis; no base item is repurchased. The server keeps the same inventory identity, records each paid addition, and applies equipped bonuses under ordinary same-type stacking. Initially supported: resistance, armor, and natural-armor bonuses. Additional effect families require review.
- Crafting and activation are separate. An item may have a reviewed recipe
  without automatic combat or activation effects. Artifacts cannot be crafted.
- Spell-storage recipes omit spells whose costly/focus requirements cannot yet
  be verified by this importer. Reviewed costly examples include Identify, Continual Flame, Raise Dead, Restoration, Stoneskin, and True Seeing, plus the restoration and stoneskin wands. Reviewed weapon and armor properties include flaming, frost, shock, keen, glamered, shadow, and silent moves on selected equipment. Other pending work includes complete named
  recipes, cooperative crafting, intelligent-item generation, arbitrary custom
  property upgrades, ordinary equipment durability/repair state, and exceptional
  rules such as epic item creation. These are not silently approximated.
