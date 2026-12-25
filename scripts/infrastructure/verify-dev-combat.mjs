// Real development D1, original synthetic records only. Exact fixture cleanup.
import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { randomUUID, randomBytes, createHash } from "node:crypto";
import { getPlatformProxy } from "wrangler";
import process from "node:process";
assert.deepEqual(process.argv.slice(2), ["--run-dev"]);
const require = createRequire(import.meta.url),
  { build } = createRequire(require.resolve("wrangler/package.json"))("esbuild");
const temp = await mkdtemp(join(tmpdir(), "ec-combat-checks-"));
const campaign = "combat-fixture-" + randomUUID(),
  spellId = "spell-fixture-" + randomUUID(),
  timedSpellId = "spell-fixture-" + randomUUID(),
  hero = "combat-fixture-" + randomUUID(),
  target = "combat-fixture-" + randomUUID(),
  users = ["owner", "player", "visitor"].map((x) => "combat-fixture-" + x + "-" + randomUUID()),
  tokens = users.map(() => randomBytes(32).toString("hex")),
  now = new Date(),
  at = now.getTime();
let proxy;
try {
  const configPath = join(temp, "wrangler.json");
  await writeFile(
    configPath,
    JSON.stringify({
      name: "endless-codex-dev-combat-test",
      compatibility_date: "2025-10-08",
      workers_dev: false,
      preview_urls: false,
      d1_databases: [
        {
          binding: "DB",
          database_name: "endless-codex-dev",
          database_id: "6e61d5e3-a4b6-44da-8db0-e3bc963ee595",
          remote: true,
        },
      ],
    }),
    { mode: 0o600 },
  );
  const file = join(temp, "checks.mjs");
  await build({
    stdin: {
      contents:
        'export {createCampaignSpellStore} from "./src/worker/database/campaign-spells";export {createD20CatalogStore} from "./src/worker/database/d20-catalog";export {createCampaignEncounterStore} from "./src/worker/database/campaign-encounters";export {createCampaignCombatStore} from "./src/worker/database/campaign-combat";export {createCampaignMemoryStore} from "./src/worker/database/campaign-memory";export {newBuiltInSheet,CampaignSystem} from "./src/shared/schemas/campaign-persistence";',
      resolveDir: process.cwd(),
      loader: "ts",
    },
    bundle: true,
    platform: "node",
    format: "esm",
    outfile: file,
    logLevel: "silent",
    tsconfig: "tsconfig.worker.json",
  });
  const {
    createCampaignSpellStore,
    createD20CatalogStore,
    createCampaignEncounterStore,
    createCampaignCombatStore,
    createCampaignMemoryStore,
    newBuiltInSheet,
    CampaignSystem,
  } = await import("file://" + file);
  proxy = await getPlatformProxy({
    configPath,
    envFiles: [],
    persist: false,
    remoteBindings: true,
  });
  const db = proxy.env.DB,
    q = (sql, ...args) => db.prepare(sql).bind(...args);
  const checks = createCampaignCombatStore(db, (sides) => (sides === 20 ? 10 : 4)),
    memories = createCampaignMemoryStore(db);
  await db.batch([
    ...users.flatMap((u, i) => [
      q("INSERT INTO users(id,display_name) VALUES(?,'Synthetic action fixture')", u),
      q(
        "INSERT INTO auth_identities(user_id,email,email_verified_at) VALUES(?,?,?)",
        u,
        u + "@example.test",
        at - 1000,
      ),
      q(
        "INSERT INTO auth_web_sessions(id,user_id,token_hash,created_at,expires_at) VALUES(?,?,?,?,?)",
        randomUUID(),
        u,
        createHash("sha256").update(tokens[i]).digest("hex"),
        at - 1000,
        at + 600000,
      ),
    ]),
    q(
      "INSERT INTO campaigns(id,owner_id,name) VALUES(?,?,'Synthetic check campaign')",
      campaign,
      users[0],
    ),
    ...users
      .slice(0, 2)
      .map((u) =>
        q(
          "INSERT INTO campaign_members(campaign_id,user_id,joined_at) VALUES(?,?,?)",
          campaign,
          u,
          at - 1000,
        ),
      ),
    q(
      "INSERT INTO campaign_rulesets(campaign_id,system,ruleset_version,sheet_version) VALUES(?,'dnd-3.5',1,1)",
      campaign,
    ),
    q(
      "INSERT INTO characters(id,campaign_id,owner_id,name) VALUES(?,?,?,'Synthetic hero')",
      hero,
      campaign,
      users[1],
    ),
    q(
      "INSERT INTO character_sheets(character_id,sheet,revision,saved_at) VALUES(?,?,1,?)",
      hero,
      JSON.stringify({
        ...newBuiltInSheet(CampaignSystem.Dnd35),
        details: {
          combat: {
            hitPoints: { current: 10, maximum: 10 },
            attacks: [
              {
                id: "strike",
                label: "Training strike",
                mode: "melee",
                damage: "1d6+2",
                damageType: ["bludgeoning"],
                attackBonuses: [5],
              },
            ],
          },
        },
      }),
      at,
    ),
  ]);
  await db.batch([
    q(
      "INSERT INTO characters(id,campaign_id,owner_id,name) VALUES(?,?,?,'Synthetic target')",
      target,
      campaign,
      users[0],
    ),
    q(
      "INSERT INTO character_sheets(character_id,sheet,revision,saved_at) VALUES(?,?,1,?)",
      target,
      JSON.stringify({
        ...newBuiltInSheet(CampaignSystem.Dnd35),
        details: {
          combat: {
            armorClass: { armor: 4 },
            hitPoints: { current: 20, maximum: 20, temporary: 3 },
          },
        },
      }),
      at,
    ),
  ]);
  const draft = {
    operationId: randomUUID(),
    expectedBranch: 0,
    attackerId: hero,
    targetId: target,
    attackerRevision: 1,
    targetRevision: 1,
    attackId: "strike",
    attackIndex: 0,
  };
  assert.equal(await checks.attack(tokens[1], campaign, draft, now), null);
  assert.equal(await checks.attack(tokens[2], campaign, draft, now), null);
  const [a, b] = await Promise.all([
    checks.attack(tokens[0], campaign, draft, now),
    checks.attack(tokens[0], campaign, draft, now),
  ]);
  assert.deepEqual(a, b);
  assert.equal(a.damage, 6);
  assert.equal(a.remainingHp, 17);
  assert.equal(a.temporaryAbsorbed, 3);
  const sheet = await q(
    "SELECT sheet,revision FROM character_sheets WHERE character_id=?",
    target,
  ).first();
  assert.equal(sheet.revision, 2);
  assert.equal(JSON.parse(sheet.sheet).details.combat.hitPoints.current, 17);
  assert.equal(
    (await memories.list(tokens[1], campaign, now)).filter(
      (m) => m.operationId === draft.operationId,
    ).length,
    1,
  );
  assert.equal(
    await checks.attack(tokens[0], campaign, { ...draft, operationId: randomUUID() }, now),
    null,
  );
  let dice = 0;
  const encounters = createCampaignEncounterStore(db, () => (++dice === 1 ? 15 : 5));
  const start = {
    operationId: randomUUID(),
    expectedBranch: 0,
    expectedVersion: 0,
    participants: [
      { characterId: hero, sheetRevision: 1 },
      { characterId: target, sheetRevision: 2 },
    ],
  };
  assert.equal(await encounters.start(tokens[1], campaign, start, now), null);
  const encounter = await encounters.start(tokens[0], campaign, start, now);
  assert.equal(encounter.version, 1);
  assert.deepEqual(await encounters.start(tokens[0], campaign, start, now), encounter);
  assert.deepEqual((await encounters.current(tokens[1], campaign, now)).encounter, encounter);
  assert.equal(await encounters.current(tokens[2], campaign, now), null);
  const roll = { ...draft, operationId: randomUUID(), targetRevision: 2 };
  assert.equal(await checks.attack(tokens[0], campaign, roll, now), null);
  const transition = {
    operationId: randomUUID(),
    expectedBranch: 0,
    expectedVersion: 1,
    action: "advance",
  };
  const results = await Promise.all([
    encounters.transition(tokens[0], campaign, transition, now),
    encounters.transition(tokens[0], campaign, { ...transition, operationId: randomUUID() }, now),
  ]);
  assert.equal(results.filter(Boolean).length, 1);
  const current = results.find(Boolean);
  assert.equal(current.turn, 1);
  const second = await encounters.transition(
    tokens[0],
    campaign,
    { ...transition, operationId: randomUUID(), expectedVersion: 2 },
    now,
  );
  assert.equal(second.round, 2);
  assert.equal(second.turn, 0);
  assert.equal(
    await checks.attack(
      tokens[0],
      campaign,
      { ...roll, encounterId: encounter.encounterId, encounterVersion: 1 },
      now,
    ),
    null,
  );
  assert.equal(
    (
      await encounters.transition(
        tokens[0],
        campaign,
        { ...transition, operationId: randomUUID(), expectedVersion: 3, action: "end" },
        now,
      )
    ).status,
    "ended",
  );
  console.log(
    "Verified live initiative: current party visibility, unauthorized denial, concurrent turn CAS, round wrap, stale attack rejection and encounter end.",
  );
  const pin = { system: CampaignSystem.Dnd35, rulesetVersion: 1, sheetVersion: 1 };
  const def = {
    schemaVersion: 1,
    kind: "spell",
    id: spellId,
    revision: 1,
    ruleset: pin,
    name: "Original healing fixture",
    metadata: {
      visibility: "catalog",
      tags: [],
      source: { key: "fixture", locator: "test", license: "original", attributionKey: "fixture" },
    },
    data: {
      level: 1,
      traditions: ["divine"],
      castingTime: "standard",
      range: "touch",
      duration: "instantaneous",
      savingThrow: "none",
    },
    extension: {
      dnd35Cast: { kind: "heal-living", count: 1, sides: 8, modifier: 0, casterLevelCap: 5 },
    },
  };
  await createD20CatalogStore(db).publish(def);
  const base = newBuiltInSheet(CampaignSystem.Dnd35);
  await db.batch([
    q(
      "UPDATE character_sheets SET revision=revision+1,sheet=? WHERE character_id=?",
      JSON.stringify({
        ...base,
        abilityScores: { str: 10, dex: 10, con: 10, int: 10, wis: 14, cha: 10 },
        details: {
          identity: { creatureTypeId: "humanoid" },
          combat: { hitPoints: { current: 8, maximum: 10 } },
          spellcasting: [
            {
              sourceId: "cleric",
              tradition: "divine",
              castingMode: "prepared",
              ability: "wis",
              casterLevel: 3,
              slots: [{ level: 1, base: 2, used: 0 }],
              spells: [{ spellId, level: 1, prepared: 2 }],
            },
          ],
        },
      }),
      hero,
    ),
    q(
      "UPDATE character_sheets SET revision=revision+1,sheet=? WHERE character_id=?",
      JSON.stringify({
        ...base,
        details: {
          identity: { creatureTypeId: "humanoid" },
          combat: { hitPoints: { current: 10, maximum: 20 } },
        },
      }),
      target,
    ),
  ]);
  const spells = createCampaignSpellStore(db, () => 4);
  const cast = {
    operationId: randomUUID(),
    expectedBranch: 0,
    casterId: hero,
    targetId: target,
    casterRevision: 2,
    targetRevision: 3,
    sourceId: "cleric",
    spellId,
    spellRevision: 1,
    level: 1,
  };
  assert.equal(await spells.cast(tokens[1], campaign, cast, now), null);
  const [first, retry] = await Promise.all([
    spells.cast(tokens[0], campaign, cast, now),
    spells.cast(tokens[0], campaign, cast, now),
  ]);
  assert.deepEqual(first, retry);
  assert.equal(first.healing, 7);
  assert.equal(first.slotsUsed, 1);
  const saved = await q(
    "SELECT sheet,revision FROM character_sheets WHERE character_id=?",
    hero,
  ).first();
  assert.equal(saved.revision, 3);
  assert.equal(JSON.parse(saved.sheet).details.spellcasting[0].slots[0].used, 1);
  assert.equal(
    await q(
      "SELECT count(*) n FROM campaign_memories WHERE campaign_id=? AND operation_id=?",
      campaign,
      cast.operationId,
    ).first("n"),
    1,
  );
  assert.equal(
    await spells.cast(tokens[0], campaign, { ...cast, operationId: randomUUID() }, now),
    null,
  );
  console.log(
    "Verified live spellcasting: exact catalog definition, one concurrent receipt, atomic healing and slot spend, one memory, stale and unauthorized denial.",
  );
  const timedDef = {
    ...def,
    id: timedSpellId,
    data: {
      level: 1,
      traditions: ["divine"],
      targeting: { mode: "creature" },
      persistence: { mode: "timed" },
      resolution: {
        effects: [
          {
            kind: "temporary-hit-points",
            amount: { kind: "fixed", value: 5 },
            duration: { value: 1, unit: "round" },
          },
        ],
      },
    },
    extension: undefined,
  };
  await createD20CatalogStore(db).publish(timedDef);
  await q(
    "UPDATE character_sheets SET revision=revision+1,sheet=? WHERE character_id=?",
    JSON.stringify({
      ...base,
      abilityScores: { str: 10, dex: 10, con: 10, int: 10, wis: 14, cha: 10 },
      details: {
        identity: { creatureTypeId: "humanoid" },
        combat: { hitPoints: { current: 8, maximum: 10 } },
        spellcasting: [
          {
            sourceId: "cleric",
            tradition: "divine",
            castingMode: "spontaneous",
            ability: "wis",
            casterLevel: 3,
            slots: [{ level: 1, base: 2 }],
            spells: [{ spellId: timedSpellId, level: 1, known: true }],
          },
        ],
      },
    }),
    hero,
  ).run();
  let clock = await encounters.current(tokens[0], campaign, now);
  let dice2 = 0;
  const timedEncounters = createCampaignEncounterStore(db, () => (++dice2 === 1 ? 19 : 1));
  const timedEncounter = await timedEncounters.start(
    tokens[0],
    campaign,
    {
      operationId: randomUUID(),
      expectedBranch: 0,
      expectedVersion: clock.version,
      participants: [
        { characterId: hero, sheetRevision: 4 },
        { characterId: target, sheetRevision: 4 },
      ],
    },
    now,
  );
  assert.ok(timedEncounter);
  clock = await timedEncounters.current(tokens[0], campaign, now);
  if (clock.encounter.order[clock.encounter.turn].characterId !== hero) {
    assert.ok(
      await timedEncounters.transition(
        tokens[0],
        campaign,
        {
          operationId: randomUUID(),
          expectedBranch: 0,
          expectedVersion: clock.version,
          action: "advance",
        },
        now,
      ),
    );
    clock = await timedEncounters.current(tokens[0], campaign, now);
  }
  const timedCast = {
    ...cast,
    operationId: randomUUID(),
    casterRevision: 4,
    targetRevision: 4,
    spellId: timedSpellId,
    encounterId: timedEncounter.encounterId,
    encounterVersion: clock.version,
  };
  const effect = await spells.cast(tokens[0], campaign, timedCast, now);
  assert.equal(effect.temporaryGranted, 5);
  while (clock.encounter.round === 1) {
    const advance = {
      operationId: randomUUID(),
      expectedBranch: 0,
      expectedVersion: clock.version,
      action: "advance",
    };
    const [a, b] = await Promise.all([
      timedEncounters.transition(tokens[0], campaign, advance, now),
      timedEncounters.transition(tokens[0], campaign, advance, now),
    ]);
    assert.deepEqual(a, b);
    assert.ok(a);
    clock = await timedEncounters.current(tokens[0], campaign, now);
  }
  const expired = await q(
    "SELECT sheet,revision FROM character_sheets WHERE character_id=?",
    target,
  ).first();
  assert.equal(expired.revision, 6);
  assert.equal(JSON.parse(expired.sheet).details.combat.hitPoints.temporary, 0);
  assert.equal(JSON.parse(expired.sheet).details.combat.temporarySpellHp, undefined);
  console.log(
    "Verified live timed spell: atomic slot and temporary HP, expiry at round boundary, duplicate advance returned same receipt.",
  );
  // Actual reviewed core spell, not a synthetic definition. Exact version 2
  // is required. The fixture DM supplies the target, the server rolls the attack.
  assert.ok(
    await timedEncounters.transition(
      tokens[0],
      campaign,
      {
        operationId: randomUUID(),
        expectedBranch: 0,
        expectedVersion: clock.version,
        action: "end",
      },
      now,
    ),
  );
  const beforeRay = await q(
    "SELECT revision FROM character_sheets WHERE character_id=?",
    hero,
  ).first();
  await q(
    "UPDATE character_sheets SET revision=revision+1,sheet=? WHERE character_id=?",
    JSON.stringify({
      ...base,
      details: {
        identity: { creatureTypeId: "humanoid" },
        combat: { hitPoints: { current: 8, maximum: 10 }, baseAttackBonus: 1 },
        spellcasting: [
          {
            sourceId: "wizard",
            tradition: "arcane",
            castingMode: "prepared",
            ability: "int",
            casterLevel: 1,
            slots: [{ level: 0, base: 2 }],
            spells: [{ spellId: "acid-splash", level: 0, prepared: 2 }],
          },
        ],
      },
    }),
    hero,
  ).run();
  const beforeRayTarget = await q(
    "SELECT revision,sheet FROM character_sheets WHERE character_id=?",
    target,
  ).first();
  const rayTarget = JSON.parse(beforeRayTarget.sheet);
  rayTarget.details.combat.armorClass = { armor: 4 };
  await q(
    "UPDATE character_sheets SET revision=revision+1,sheet=? WHERE character_id=?",
    JSON.stringify(rayTarget),
    target,
  ).run();
  const ray = createCampaignSpellStore(db, (sides) => (sides === 20 ? 15 : 2));
  const rayDraft = {
    ...cast,
    operationId: randomUUID(),
    casterRevision: beforeRay.revision + 1,
    targetRevision: beforeRayTarget.revision + 1,
    spellId: "acid-splash",
    spellRevision: 2,
    sourceId: "wizard",
    level: 0,
  };
  assert.equal(await ray.cast(tokens[0], campaign, { ...rayDraft, spellRevision: 1 }, now), null);
  const rayResult = await ray.cast(tokens[0], campaign, rayDraft, now);
  assert.equal(rayResult.attackHit, true);
  assert.equal(rayResult.damage, 2);
  assert.equal(rayResult.slotsUsed, 1);
  assert.equal(rayResult.remainingHp, rayResult.previousHp - 2);
  console.log(
    "Verified actual SRD Acid Splash revision two: server touch attack, acid damage and one slot; reference-only revision refused.",
  );
  const fireCaster = await q(
    "SELECT revision FROM character_sheets WHERE character_id=?",
    hero,
  ).first();
  const fireTarget = await q(
    "SELECT revision FROM character_sheets WHERE character_id=?",
    target,
  ).first();
  const targetBase = {
    ...base,
    details: {
      identity: { creatureTypeId: "humanoid" },
      combat: { hitPoints: { current: 40, maximum: 40 }, savingThrows: { reflex: { base: 0 } } },
    },
  };
  await db.batch([
    q(
      "UPDATE character_sheets SET revision=revision+1,sheet=? WHERE character_id=?",
      JSON.stringify({
        ...targetBase,
        abilityScores: { str: 10, dex: 10, con: 10, int: 16, wis: 10, cha: 10 },
        details: {
          ...targetBase.details,
          spellcasting: [
            {
              sourceId: "wizard",
              tradition: "arcane",
              castingMode: "prepared",
              ability: "int",
              casterLevel: 5,
              slots: [{ level: 3, base: 2 }],
              spells: [{ spellId: "fireball", level: 3, prepared: 2 }],
            },
          ],
          resources: [{ id: "material-fireball", maximum: 2, used: 0 }],
        },
      }),
      hero,
    ),
    q(
      "UPDATE character_sheets SET revision=revision+1,sheet=? WHERE character_id=?",
      JSON.stringify(targetBase),
      target,
    ),
  ]);
  let fireClock = await encounters.current(tokens[0], campaign, now);
  let fireDie = 0;
  const fireTurns = createCampaignEncounterStore(db, () => (++fireDie === 1 ? 19 : 1));
  const fireEncounter = await fireTurns.start(
    tokens[0],
    campaign,
    {
      operationId: randomUUID(),
      expectedBranch: 0,
      expectedVersion: fireClock.version,
      participants: [
        { characterId: hero, sheetRevision: fireCaster.revision + 1 },
        { characterId: target, sheetRevision: fireTarget.revision + 1 },
      ],
    },
    now,
  );
  assert.ok(fireEncounter);
  fireClock = await fireTurns.current(tokens[0], campaign, now);
  if (fireClock.encounter.order[fireClock.encounter.turn].characterId !== hero) {
    await fireTurns.transition(
      tokens[0],
      campaign,
      {
        operationId: randomUUID(),
        expectedBranch: 0,
        expectedVersion: fireClock.version,
        action: "advance",
      },
      now,
    );
    fireClock = await fireTurns.current(tokens[0], campaign, now);
  }
  const fireball = createCampaignSpellStore(db, (sides) => (sides === 20 ? 1 : 4));
  const fireDraft = {
    operationId: randomUUID(),
    expectedBranch: 0,
    casterId: hero,
    casterRevision: fireCaster.revision + 1,
    sourceId: "wizard",
    spellId: "fireball",
    spellRevision: 2,
    level: 3,
    encounterId: fireClock.encounter.encounterId,
    encounterVersion: fireClock.version,
    targets: [
      { targetId: hero, targetRevision: fireCaster.revision + 1 },
      { targetId: target, targetRevision: fireTarget.revision + 1 },
    ],
  };
  const [fireResult, fireRetry] = await Promise.all([
    fireball.castArea(tokens[0], campaign, fireDraft, now),
    fireball.castArea(tokens[0], campaign, fireDraft, now),
  ]);
  assert.deepEqual(fireResult, fireRetry);
  assert.equal(fireResult.slotsUsed, 1);
  assert.deepEqual(
    fireResult.targets.map((t) => t.damage),
    [20, 20],
  );
  const updatedFire = await q(
    "SELECT sheet,revision FROM character_sheets WHERE character_id=?",
    hero,
  ).first();
  assert.equal(JSON.parse(updatedFire.sheet).details.resources[0].used, 1);
  assert.equal(JSON.parse(updatedFire.sheet).details.spellcasting[0].slots[0].used, 1);
  assert.equal(JSON.parse(updatedFire.sheet).details.combat.hitPoints.current, 20);
  console.log(
    "Verified live SRD Fireball revision two: five shared damage dice, two targets, one material use and one spell slot, duplicate receipt.",
  );
  console.log(
    "Verified live development combat: DM authorization, one concurrent receipt, atomic HP and memory, stale revision denial.",
  );
} finally {
  try {
    if (proxy) {
      const db = proxy.env.DB;
      await db.batch([
        db.prepare("DELETE FROM campaign_spell_receipts WHERE campaign_id=?").bind(campaign),
        db
          .prepare("DELETE FROM d20_catalog_entities WHERE entity_id IN (?,?)")
          .bind(spellId, timedSpellId),
        db.prepare("DELETE FROM campaign_combat_receipts WHERE campaign_id=?").bind(campaign),
        db.prepare("DELETE FROM campaign_memories WHERE campaign_id=?").bind(campaign),
        db
          .prepare("DELETE FROM characters WHERE id IN (?,?) AND campaign_id=?")
          .bind(hero, target, campaign),
        db.prepare("DELETE FROM campaign_members WHERE campaign_id=?").bind(campaign),
        db.prepare("DELETE FROM campaigns WHERE id=?").bind(campaign),
        ...users.flatMap((u) => [
          db.prepare("DELETE FROM auth_web_sessions WHERE user_id=?").bind(u),
          db.prepare("DELETE FROM auth_identities WHERE user_id=?").bind(u),
          db.prepare("DELETE FROM users WHERE id=?").bind(u),
        ]),
      ]);
      assert.equal(
        await db.prepare("SELECT count(*) n FROM campaigns WHERE id=?").bind(campaign).first("n"),
        0,
      );
      console.log("Exact synthetic development fixtures removed.");
    }
  } finally {
    await proxy?.dispose();
    await rm(temp, { recursive: true, force: true });
  }
}
