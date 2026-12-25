import { targetedPowerSchema } from "@/shared/rules-engine/dnd35-targeted-power";
import { alchemyUseSchema, alchemyResolveSchema } from "@/shared/rules-engine/dnd35-alchemy-use";
import {
  psionicDispelCommandSchema,
  firstTenCommandSchema,
  specialAttackCommandSchema,
} from "@/shared/rules-engine/dnd35-feat-first-ten";
import { wilderCommandSchema } from "@/shared/rules-engine/dnd35-wilder";
import { bladewindSchema, soulknifeCommandSchema } from "@/shared/rules-engine/dnd35-soulknife";
import { psychicWarriorCommandSchema } from "@/shared/rules-engine/dnd35-psychic-warrior";
import { crystalDeliverySchema, psionCommandSchema } from "@/shared/rules-engine/dnd35-psion";
import { sorcererCommandSchema } from "@/shared/rules-engine/dnd35-sorcerer";
import { fighterCommandSchema } from "@/shared/rules-engine/dnd35-fighter";
import { rangerCommandSchema } from "@/shared/rules-engine/dnd35-ranger";
import { paladinCommandSchema, paladinPowerSchema } from "@/shared/rules-engine/dnd35-paladin";
import { monkCommandSchema, monkPalmReleaseSchema } from "@/shared/rules-engine/dnd35-monk";
import { druidCommandSchema } from "@/shared/rules-engine/dnd35-druid";
import {
  clericCommandSchema,
  clericTurningSchema,
  clericPowerSchema,
} from "@/shared/rules-engine/dnd35-cleric";
import { bardCommandSchema, bardPerformanceSchema } from "@/shared/rules-engine/dnd35-bard";
import {
  barbarianCommandSchema,
  barbarianFlankable,
  barbarianTrapSense,
  barbarianUncannyDodge,
} from "@/shared/rules-engine/dnd35-barbarian";
import {
  enchantmentQuoteSchema,
  quoteClassicEnchantment,
} from "@/shared/rules-engine/dnd35-crafting";
import {
  artificerWorkshopSchema,
  artificerAdvanceSchema,
  artificerSalvageSchema,
} from "@/shared/rules-engine/original/artificer-runtime";
import { campaignProgressionEngine } from "@/shared/rules-engine/dnd35-progression";
import { classicManeuverSchema } from "@/shared/rules-engine/dnd35-maneuvers";
import { classicAfflictionCommandSchema } from "@/shared/schemas/dnd35-afflictions";
import {
  classicConditionCommandSchema,
  classicConditionIds,
} from "@/shared/rules-engine/dnd35-conditions";
import {
  classicSkillActionSchema,
  classicSkillTasks,
} from "@/shared/rules-engine/dnd35-skill-actions";
import { skillAllocationRequestSchema } from "@/shared/rules-engine/dnd35-skills";
import {
  concentrationCommandSchema,
  spellCastSchema,
  spellAreaCastSchema,
} from "@/shared/schemas/spell-actions";
import {
  magicItemActivationSchema,
  magicItemCraftSchema,
} from "@/shared/rules-engine/dnd35-magic-items";
import { planarAllySchema } from "@/shared/rules-engine/dnd35-planar-ally";
import { summonActionSchema } from "@/shared/rules-engine/dnd35-summon-actions";
import { preparationRequestSchema } from "@/shared/rules-engine/dnd35-preparation";
import { createCampaignSpellStore } from "@/worker/database/campaign-spells";
import { encounterStartSchema, encounterTransitionSchema } from "@/shared/schemas/combat-encounter";
import { createCampaignEncounterStore } from "@/worker/database/campaign-encounters";
import { combatAttackSchema } from "@/shared/schemas/combat-actions";
import { createCampaignCombatStore } from "@/worker/database/campaign-combat";
import { createCampaignActionChecks } from "@/worker/database/campaign-action-checks";
import {
  gameplayActionDraftSchema,
  gameplayApprovalSchema,
  gameplayRollSchema,
} from "@/shared/schemas/gameplay-actions";
import { executeDevelopmentTurn } from "@/worker/lib/rules/ai-narrator";
import { aiTurnDraftSchema } from "@/shared/schemas/ai-gameplay";
import { createCampaignMemoryStore } from "@/worker/database/campaign-memory";
import { campaignMemoryDraftSchema } from "@/shared/schemas/campaign-memory";
import { projectD20Character } from "@/shared/d20/character-projection";
import { campaignRulesEngine } from "@/shared/rules-engine";
import { publishCampaignLive } from "@/worker/routes/campaign-live";
import { campaignSyncScopeSchema, campaignSyncStateSchema } from "@/shared/schemas/campaign-sync";
import { createCampaignEquipmentCatalog } from "@/worker/database/campaign-equipment-catalog";
import { createCampaignLifecycleStore } from "@/worker/database/campaign-lifecycle";
import { createCampaignCheckpointStore } from "@/worker/database/campaign-checkpoints";
import { createCampaignGameplayStore } from "@/worker/database/campaign-gameplay";
import {
  characterSheetSchema,
  campaignWorldSchema,
  campaignProgressSchema,
  grantCampaignExperienceSchema,
  grantCampaignItemSchema,
  grantCampaignCurrencySchema,
  newCampaignSchema,
  newCharacterSchema,
  newCampaignCheckpointSchema,
} from "@/shared/schemas/campaign-persistence";
import { createCampaignPersistenceStore } from "@/worker/database/campaign-persistence";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import type { RequestContext } from "@/worker/lib/request/context";
import { createAuthorizationStore, idPattern } from "@/worker/database/authorization";
import { campaignRelease, staffRelease } from "@/worker/database/authorization-release";
import { createProductAuthorization } from "@/worker/database/product-authorization";
import {
  campaignAuthorizationCommand,
  createCampaignAuthorizationActions,
} from "@/worker/database/campaign-authorization-actions";
import {
  campaignMembershipCommand,
  createCampaignMembershipActions,
} from "@/worker/database/campaign-membership-actions";
import {
  staffAuthorizationCommand,
  createStaffAuthorizationActions,
} from "@/worker/database/staff-authorization-actions";
import { readLoopbackAuthOrigin } from "@/worker/lib/auth/preview-origin";
import { readAuthPreviewOrigin } from "@/worker/lib/auth/hosted-preview-origin";
import {
  browserSessionCsrf,
  readWebAuthCookie,
  verifyBrowserSessionCsrf,
} from "@/worker/lib/auth/session-csrf";
import { publicProcedure, router } from "@/worker/trpc/trpc";

const id = z.string().regex(idPattern);
const scope = z.strictObject({ campaignId: id });
const page = scope.extend({ after: id.optional() });
const purpose = "product-authorization";

async function productContext(ctx: RequestContext) {
  ctx.deadline.throwIfAborted();
  const vars = ctx.env as Record<string, unknown>;
  const origin = await readAuthPreviewOrigin(
    ctx.request,
    vars.AUTH_OAUTH_PREVIEW_ORIGIN,
    ctx.config.environment,
    vars.AUTH_HOSTED_DEV_PREVIEW_ENABLED,
  );
  if (
    (ctx.config.environment !== "development" && ctx.config.environment !== "test") ||
    vars.AUTH_PRODUCT_ROUTES_ENABLED !== "true" ||
    !ctx.env.DB ||
    !origin ||
    new URL(ctx.request.url).origin !== origin
  )
    throw new TRPCError({ code: "NOT_FOUND" });
  // Cookie-only until native handoffs carry verified staff MFA evidence.
  if (ctx.request.headers.has("Authorization")) throw new TRPCError({ code: "UNAUTHORIZED" });
  const suppliedOrigin = ctx.request.headers.get("Origin");
  const fetchSite = ctx.request.headers.get("Sec-Fetch-Site");
  if (
    (suppliedOrigin && suppliedOrigin !== origin) ||
    fetchSite === "cross-site" ||
    fetchSite === "same-site"
  )
    throw new TRPCError({ code: "FORBIDDEN" });
  const token = readWebAuthCookie(ctx.request);
  if (!token) throw new TRPCError({ code: "UNAUTHORIZED" });
  return { db: ctx.env.DB, token, origin };
}
function result<T>(row: T | null): T {
  // An inaccessible resource must be indistinguishable from a nonexistent one.
  if (row === null) throw new TRPCError({ code: "NOT_FOUND" });
  return row;
}
async function mutationContext(ctx: RequestContext, bootstrap = false) {
  const access = await productContext(ctx);
  if (
    ctx.request.method !== "POST" ||
    ctx.request.headers.get("Origin") !== access.origin ||
    (!bootstrap &&
      !(await verifyBrowserSessionCsrf(
        access.token,
        ctx.request.headers.get("X-CSRF-Token"),
        purpose,
      )))
  )
    throw new TRPCError({ code: "FORBIDDEN" });
  ctx.deadline.throwIfAborted();
  return access;
}

function requirePersistencePreview(ctx: RequestContext) {
  const flags = ctx.env as unknown as Record<string, unknown>;
  if (
    flags.AUTH_CAMPAIGN_PERSISTENCE_PREVIEW_ENABLED !== "true" ||
    (!readLoopbackAuthOrigin(flags.AUTH_OAUTH_PREVIEW_ORIGIN) &&
      !(
        ctx.config.environment === "development" &&
        flags.AUTH_HOSTED_DEV_PREVIEW_ENABLED === "true" &&
        flags.AUTH_OAUTH_PREVIEW_ORIGIN === "https://dev.endless-codex.com" &&
        new URL(ctx.request.url).origin === "https://dev.endless-codex.com"
      ))
  ) {
    throw new TRPCError({ code: "NOT_FOUND" });
  }
}

const lifecycleCommand = { action: z.enum(["delete", "recover"]), confirm: z.literal(true) };

export const aiProductRouter = router({
  narrate: publicProcedure
    .input(scope.extend(aiTurnDraftSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const flags = ctx.env as Record<string, unknown>;
      if (flags.AUTH_AI_NARRATOR_DEV_ENABLED !== "true") throw new TRPCError({ code: "NOT_FOUND" });
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return executeDevelopmentTurn(
        {
          DB: db,
          RULESET_EMBEDDINGS: ctx.env.RULESET_EMBEDDINGS,
          RULESET_PLUGIN_INDEX: ctx.env.RULESET_PLUGIN_INDEX,
        },
        token,
        campaignId,
        draft,
        ctx.deadline,
      );
    }),
});
export const campaignProductRouter = router({
  conditionCatalog: publicProcedure.input(scope).query(async ({ ctx, input }) => {
    requirePersistencePreview(ctx);
    const { db, token } = await productContext(ctx);
    result(await createCampaignMemoryStore(db).authorized(token, input.campaignId, new Date()));
    return classicConditionIds;
  }),
  firstTenFeat: publicProcedure
    .input(scope.extend(firstTenCommandSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).firstTenFeat(token, campaignId, draft, new Date()),
      );
    }),
  setCondition: publicProcedure
    .input(scope.extend(classicConditionCommandSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).condition(token, campaignId, draft, new Date()),
      );
    }),
  barbarianDefenses: publicProcedure
    .input(scope.extend({ characterId: id, rogueLevels: z.number().int().nonnegative().max(200) }))
    .query(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await productContext(ctx);
      const stored = result(
        await createCampaignPersistenceStore(db).readSheet(
          token,
          input.campaignId,
          input.characterId,
          new Date(),
        ),
      );
      if (stored.sheet.system !== "dnd-3.5") return result(null);
      return {
        trapArmorBonus: barbarianTrapSense(stored.sheet),
        trapReflexBonus: barbarianTrapSense(stored.sheet),
        uncannyDodge: barbarianUncannyDodge(stored.sheet),
        flankable: barbarianFlankable(stored.sheet, input.rogueLevels),
      };
    }),
  bardPerformance: publicProcedure
    .input(scope.extend(bardPerformanceSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).bardPerformance(token, campaignId, draft, new Date()),
      );
    }),
  clericPower: publicProcedure
    .input(scope.extend(clericPowerSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).clericPower(token, campaignId, draft, new Date()),
      );
    }),
  clericTurning: publicProcedure
    .input(scope.extend(clericTurningSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).clericTurning(token, campaignId, draft, new Date()),
      );
    }),
  monkPalmRelease: publicProcedure
    .input(scope.extend(monkPalmReleaseSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).monkPalmRelease(token, campaignId, draft, new Date()),
      );
    }),
  targetedPower: publicProcedure
    .input(scope.extend(targetedPowerSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).targetedPower(token, campaignId, draft, new Date()),
      );
    }),
  crystalDelivery: publicProcedure
    .input(scope.extend(crystalDeliverySchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).crystalDelivery(token, campaignId, draft, new Date()),
      );
    }),
  bladewind: publicProcedure
    .input(scope.extend(bladewindSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).bladewind(token, campaignId, draft, new Date()),
      );
    }),
  soulknifeAction: publicProcedure
    .input(scope.extend(soulknifeCommandSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).soulknifeAction(token, campaignId, draft, new Date()),
      );
    }),
  wilderAction: publicProcedure
    .input(scope.extend(wilderCommandSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).wilderAction(token, campaignId, draft, new Date()),
      );
    }),
  psychicWarriorAction: publicProcedure
    .input(scope.extend(psychicWarriorCommandSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).psychicWarriorAction(
          token,
          campaignId,
          draft,
          new Date(),
        ),
      );
    }),
  alchemyResolve: publicProcedure
    .input(scope.extend(alchemyResolveSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).alchemyResolve(token, campaignId, draft, new Date()),
      );
    }),
  alchemyUse: publicProcedure
    .input(scope.extend(alchemyUseSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).alchemyUse(token, campaignId, draft, new Date()),
      );
    }),
  specialAttack: publicProcedure
    .input(scope.extend(specialAttackCommandSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).specialAttack(token, campaignId, draft, new Date()),
      );
    }),
  psionicDispel: publicProcedure
    .input(scope.extend(psionicDispelCommandSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).psionicDispel(token, campaignId, draft, new Date()),
      );
    }),
  psionAction: publicProcedure
    .input(scope.extend(psionCommandSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).psionAction(token, campaignId, draft, new Date()),
      );
    }),
  wizardAction: publicProcedure
    .input(scope.extend(sorcererCommandSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).wizardAction(token, campaignId, draft, new Date()),
      );
    }),
  sorcererAction: publicProcedure
    .input(scope.extend(sorcererCommandSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).sorcererAction(token, campaignId, draft, new Date()),
      );
    }),
  fighterAction: publicProcedure
    .input(scope.extend(fighterCommandSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).fighterAction(token, campaignId, draft, new Date()),
      );
    }),
  rangerAction: publicProcedure
    .input(scope.extend(rangerCommandSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).rangerAction(token, campaignId, draft, new Date()),
      );
    }),
  paladinAction: publicProcedure
    .input(scope.extend(paladinCommandSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).paladinAction(token, campaignId, draft, new Date()),
      );
    }),
  paladinPower: publicProcedure
    .input(scope.extend(paladinPowerSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).paladinPower(token, campaignId, draft, new Date()),
      );
    }),
  monkAction: publicProcedure
    .input(scope.extend(monkCommandSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).monkAction(token, campaignId, draft, new Date()),
      );
    }),
  druidAction: publicProcedure
    .input(scope.extend(druidCommandSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).druidAction(token, campaignId, draft, new Date()),
      );
    }),
  clericAction: publicProcedure
    .input(scope.extend(clericCommandSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).clericAction(token, campaignId, draft, new Date()),
      );
    }),
  bardAction: publicProcedure
    .input(scope.extend(bardCommandSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).bardAction(token, campaignId, draft, new Date()),
      );
    }),
  barbarianAction: publicProcedure
    .input(scope.extend(barbarianCommandSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).barbarianAction(token, campaignId, draft, new Date()),
      );
    }),
  advanceArtificer: publicProcedure
    .input(scope.extend(artificerAdvanceSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).advanceArtificer(token, campaignId, draft, new Date()),
      );
    }),
  artificerWorkshop: publicProcedure
    .input(scope.extend(artificerWorkshopSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).artificerWorkshop(token, campaignId, draft, new Date()),
      );
    }),
  salvageArtificer: publicProcedure
    .input(scope.extend(artificerSalvageSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).salvageArtificer(token, campaignId, draft, new Date()),
      );
    }),
  combatManeuver: publicProcedure
    .input(scope.extend(classicManeuverSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).maneuver(token, campaignId, draft, new Date()),
      );
    }),
  setAffliction: publicProcedure
    .input(scope.extend(classicAfflictionCommandSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).affliction(token, campaignId, draft, new Date()),
      );
    }),
  skillTasks: publicProcedure.input(scope).query(async ({ ctx, input }) => {
    requirePersistencePreview(ctx);
    const { db, token } = await productContext(ctx);
    result(await createCampaignMemoryStore(db).authorized(token, input.campaignId, new Date()));
    return classicSkillTasks();
  }),
  resolveSkillAction: publicProcedure
    .input(scope.extend(classicSkillActionSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).skillAction(token, campaignId, draft, new Date()),
      );
    }),
  allocateSkills: publicProcedure
    .input(scope.extend(skillAllocationRequestSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).skillAllocation(token, campaignId, draft, new Date()),
      );
    }),
  quoteEnchantment: publicProcedure
    .input(scope.extend(enchantmentQuoteSchema.shape))
    .query(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await productContext(ctx);
      const { campaignId, ...quote } = input;
      const pin = result(
        await createCampaignPersistenceStore(db).ruleset(token, campaignId, new Date()),
      );
      if (pin.system !== "dnd-3.5" || pin.rulesetVersion !== 1 || pin.sheetVersion !== 1)
        return result(null);
      return result(quoteClassicEnchantment(quote));
    }),
  craftMagicItem: publicProcedure
    .input(scope.extend(magicItemCraftSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).craftItem(token, campaignId, draft, new Date()),
      );
    }),
  activateMagicItem: publicProcedure
    .input(scope.extend(magicItemActivationSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).activateItem(token, campaignId, draft, new Date()),
      );
    }),
  planarAlly: publicProcedure
    .input(scope.extend(planarAllySchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).planarAlly(token, campaignId, draft, new Date()),
      );
    }),
  summonAttack: publicProcedure
    .input(scope.extend(summonActionSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).summonAttack(token, campaignId, draft, new Date()),
      );
    }),
  prepareSpells: publicProcedure
    .input(scope.extend(preparationRequestSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).prepare(token, campaignId, draft, new Date()),
      );
    }),
  concentration: publicProcedure
    .input(scope.extend(concentrationCommandSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).concentration(token, campaignId, draft, new Date()),
      );
    }),
  castAreaSpell: publicProcedure
    .input(scope.extend(spellAreaCastSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignSpellStore(db).castArea(token, campaignId, draft, new Date()),
      );
    }),
  castSpell: publicProcedure
    .input(scope.extend(spellCastSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(await createCampaignSpellStore(db).cast(token, campaignId, draft, new Date()));
    }),
  startEncounter: publicProcedure
    .input(scope.extend(encounterStartSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignEncounterStore(db).start(token, campaignId, draft, new Date()),
      );
    }),
  advanceEncounter: publicProcedure
    .input(scope.extend(encounterTransitionSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignEncounterStore(db).transition(token, campaignId, draft, new Date()),
      );
    }),
  encounter: publicProcedure.input(scope).query(async ({ ctx, input }) => {
    requirePersistencePreview(ctx);
    const { db, token } = await productContext(ctx);
    return result(
      await createCampaignEncounterStore(db).current(token, input.campaignId, new Date()),
    );
  }),
  resolveAttack: publicProcedure
    .input(scope.extend(combatAttackSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignCombatStore(db).attack(token, campaignId, draft, new Date()),
      );
    }),
  submitAction: publicProcedure
    .input(scope.extend(gameplayActionDraftSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignActionChecks(db).submit(token, campaignId, draft, new Date()),
      );
    }),
  approveAction: publicProcedure
    .input(scope.extend(gameplayApprovalSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignActionChecks(db).approve(token, campaignId, draft, new Date()),
      );
    }),
  pendingActions: publicProcedure.input(scope).query(async ({ ctx, input }) => {
    requirePersistencePreview(ctx);
    const { db, token } = await productContext(ctx);
    return result(
      await createCampaignActionChecks(db).pending(token, input.campaignId, new Date()),
    );
  }),
  resolveAction: publicProcedure
    .input(scope.extend(gameplayRollSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignActionChecks(db).resolve(token, campaignId, draft, new Date()),
      );
    }),
  memories: publicProcedure.input(scope).query(async ({ ctx, input }) => {
    requirePersistencePreview(ctx);
    const { db, token } = await productContext(ctx);
    const store = createCampaignMemoryStore(db);
    const now = new Date();
    const access = result(await store.authorized(token, input.campaignId, now));
    return {
      branch: access.branch,
      memories: result(await store.list(token, input.campaignId, now)),
    };
  }),
  remember: publicProcedure
    .input(scope.extend(campaignMemoryDraftSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      return result(
        await createCampaignMemoryStore(db).append(token, campaignId, draft, new Date()),
      );
    }),
  syncState: publicProcedure
    .input(campaignSyncScopeSchema)
    .output(campaignSyncStateSchema)
    .query(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await productContext(ctx);
      return result(
        await createCampaignPersistenceStore(db).readSyncMarker(token, input, new Date()),
      );
    }),

  equipmentCatalog: publicProcedure
    .input(page.extend({ query: z.string().trim().max(80).default("") }))
    .query(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await productContext(ctx);
      return result(
        await createCampaignEquipmentCatalog(db).list(
          token,
          input.campaignId,
          input.after ?? "",
          input.query,
          new Date(),
        ),
      );
    }),
  recoveryBin: publicProcedure
    .input(z.strictObject({ after: id.optional() }))
    .query(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await productContext(ctx);
      return result(
        await createCampaignLifecycleStore(db).list(
          { kind: "campaign" },
          token,
          input.after ?? "",
          new Date(),
        ),
      );
    }),
  changeLifecycle: publicProcedure
    .input(scope.extend(lifecycleCommand))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      return result(
        await createCampaignLifecycleStore(db).change(
          { kind: "campaign" },
          input.campaignId,
          input.action,
          token,
          new Date(),
        ),
      );
    }),
  characterRecoveryBin: publicProcedure.input(page).query(async ({ ctx, input }) => {
    requirePersistencePreview(ctx);
    const { db, token } = await productContext(ctx);
    return result(
      await createCampaignLifecycleStore(db).list(
        { kind: "character", campaignId: input.campaignId },
        token,
        input.after ?? "",
        new Date(),
      ),
    );
  }),
  changeCharacterLifecycle: publicProcedure
    .input(scope.extend({ characterId: id, ...lifecycleCommand }))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      return result(
        await createCampaignLifecycleStore(db).change(
          { kind: "character", campaignId: input.campaignId },
          input.characterId,
          input.action,
          token,
          new Date(),
        ),
      );
    }),
  executeCheckpointRestore: publicProcedure
    .input(
      scope.extend({
        checkpointId: z.uuid(),
        requestId: z.uuid(),
        stateFingerprint: z.string().regex(/^[0-9a-f]{64}$/),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const restored = await createCampaignCheckpointStore(db).executeRestore(
        token,
        input.campaignId,
        input.checkpointId,
        input.requestId,
        input.stateFingerprint,
        new Date(),
      );
      if (!restored)
        throw new TRPCError({
          code: "CONFLICT",
          message:
            "Restore unavailable. Review the roster and request a fresh approval if the campaign changed.",
        });
      publishCampaignLive(ctx, input.campaignId);
      return restored;
    }),

  restoreQueue: publicProcedure.input(scope).query(async ({ ctx, input }) => {
    requirePersistencePreview(ctx);
    const { db, token } = await productContext(ctx);
    return result(
      await createCampaignCheckpointStore(db).queue(token, input.campaignId, new Date()),
    );
  }),
  appointRestoreRequester: publicProcedure
    .input(scope.extend({ userId: id }))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      return result(
        await createCampaignCheckpointStore(db).appoint(
          token,
          input.campaignId,
          input.userId,
          new Date(),
        ),
      );
    }),
  revokeRestoreRequester: publicProcedure.input(scope).mutation(async ({ ctx, input }) => {
    requirePersistencePreview(ctx);
    const { db, token } = await mutationContext(ctx);
    return result(
      await createCampaignCheckpointStore(db).revoke(token, input.campaignId, new Date()),
    );
  }),
  requestCheckpointRestore: publicProcedure
    .input(scope.extend({ checkpointId: z.uuid(), requestId: z.uuid() }))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      return result(
        await createCampaignCheckpointStore(db).ask(
          token,
          input.campaignId,
          input.checkpointId,
          input.requestId,
          new Date(),
        ),
      );
    }),
  approveCheckpointRestore: publicProcedure
    .input(
      scope.extend({
        checkpointId: z.uuid(),
        requestId: z.uuid(),
        stateFingerprint: z.string().regex(/^[0-9a-f]{64}$/),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const approval = await createCampaignCheckpointStore(db).approve(
        token,
        input.campaignId,
        input.checkpointId,
        input.requestId,
        input.stateFingerprint,
        new Date(),
      );
      if (!approval)
        throw new TRPCError({
          code: "CONFLICT",
          message: "Approval unavailable. Review the current checkpoint and request again.",
        });
      return approval;
    }),
  grantExperience: publicProcedure
    .input(scope.extend(grantCampaignExperienceSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...reward } = input;
      const outcome = await createCampaignGameplayStore(db).grantExperience(
        token,
        campaignId,
        reward,
        new Date(),
      );
      if (outcome.state === "missing") throw new TRPCError({ code: "NOT_FOUND" });
      if (outcome.state === "conflict")
        throw new TRPCError({
          code: "CONFLICT",
          message: "That operation ID is already used by a different reward.",
        });
      if (outcome.state === "granted")
        publishCampaignLive(ctx, campaignId, { characterId: reward.characterId });
      return outcome;
    }),
  grantItem: publicProcedure
    .input(scope.extend(grantCampaignItemSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...reward } = input;
      const outcome = await createCampaignGameplayStore(db).grantItem(
        token,
        campaignId,
        reward,
        new Date(),
      );
      if (outcome.state === "missing") throw new TRPCError({ code: "NOT_FOUND" });
      if (outcome.state === "conflict")
        throw new TRPCError({
          code: "CONFLICT",
          message: "That operation ID is already used by a different reward.",
        });
      return outcome;
    }),
  grantCurrency: publicProcedure
    .input(scope.extend(grantCampaignCurrencySchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...reward } = input;
      const outcome = await createCampaignGameplayStore(db).grantCurrency(
        token,
        campaignId,
        reward,
        new Date(),
      );
      if (outcome.state === "missing") throw new TRPCError({ code: "NOT_FOUND" });
      if (outcome.state === "conflict")
        throw new TRPCError({
          code: "CONFLICT",
          message: "That operation ID is already used by a different reward.",
        });
      return outcome;
    }),
  previewCheckpoint: publicProcedure
    .input(scope.extend({ checkpointId: z.uuid() }))
    .query(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await productContext(ctx);
      return result(
        await createCampaignCheckpointStore(db).preview(
          token,
          input.campaignId,
          input.checkpointId,
          new Date(),
        ),
      );
    }),
  checkpoints: publicProcedure.input(scope).query(async ({ ctx, input }) => {
    requirePersistencePreview(ctx);
    const { db, token } = await productContext(ctx);
    return result(
      await createCampaignCheckpointStore(db).list(token, input.campaignId, new Date()),
    );
  }),

  progress: publicProcedure.input(scope).query(async ({ ctx, input }) => {
    requirePersistencePreview(ctx);
    const { db, token } = await productContext(ctx);
    return result(
      await createCampaignCheckpointStore(db).readProgress(token, input.campaignId, new Date()),
    );
  }),
  saveProgress: publicProcedure
    .input(scope.extend(campaignProgressSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      const store = createCampaignCheckpointStore(db);
      const saved = await store.saveProgress(token, campaignId, draft, new Date());
      if (saved) return saved;
      result(await store.readProgress(token, campaignId, new Date()));
      throw new TRPCError({
        code: "CONFLICT",
        message: "Progress changed. Refresh the tracker before saving.",
      });
    }),
  playSession: publicProcedure.input(scope).query(async ({ ctx, input }) => {
    requirePersistencePreview(ctx);
    const { db, token } = await productContext(ctx);
    return result(
      await createCampaignCheckpointStore(db).playSession(token, input.campaignId, new Date()),
    );
  }),
  startPlaySession: publicProcedure
    .input(scope.extend({ sessionId: z.uuid() }))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const store = createCampaignCheckpointStore(db);
      const started = await store.startPlaySession(
        token,
        input.campaignId,
        input.sessionId,
        new Date(),
      );
      if (!started) {
        result(await store.playSession(token, input.campaignId, new Date()));
        throw new TRPCError({ code: "CONFLICT", message: "Another play session is already open." });
      }
      return { id: started.id, startedAt: started.startedAt };
    }),
  endPlaySession: publicProcedure
    .input(scope.extend({ sessionId: z.uuid() }))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const outcome = await createCampaignCheckpointStore(db).endPlaySession(
        token,
        input.campaignId,
        input.sessionId,
        new Date(),
      );
      if (outcome.state === "missing") throw new TRPCError({ code: "NOT_FOUND" });
      if (outcome.state === "slots-pinned")
        throw new TRPCError({
          code: "CONFLICT",
          message: "Unpin a checkpoint before ending the play session.",
        });
      if (outcome.state === "unavailable")
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "No complete checkpoint could be saved. Your play session is still open.",
        });
      return outcome;
    }),
  createCheckpoint: publicProcedure
    .input(scope.extend(newCampaignCheckpointSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const { campaignId, ...draft } = input;
      const outcome = await createCampaignCheckpointStore(db).create(
        token,
        campaignId,
        draft,
        new Date(),
      );
      if (outcome.state === "missing") throw new TRPCError({ code: "NOT_FOUND" });
      if (outcome.state === "slots-pinned")
        throw new TRPCError({ code: "CONFLICT", message: "Unpin a checkpoint to save a new one." });
      if (outcome.state === "conflict")
        throw new TRPCError({ code: "CONFLICT", message: "That checkpoint ID is already used." });
      if (outcome.state === "unavailable")
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "The current campaign cannot be captured completely.",
        });
      return outcome;
    }),
  pinCheckpoint: publicProcedure
    .input(scope.extend({ checkpointId: z.uuid(), pinned: z.boolean() }))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      return result(
        await createCampaignCheckpointStore(db).pin(
          token,
          input.campaignId,
          input.checkpointId,
          input.pinned,
          new Date(),
        ),
      );
    }),
  rewardTargets: publicProcedure.input(page).query(async ({ ctx, input }) => {
    requirePersistencePreview(ctx);
    const { db, token } = await productContext(ctx);
    return result(
      await createCampaignGameplayStore(db).rewardTargets(
        token,
        input.campaignId,
        input.after ?? "",
        new Date(),
      ),
    );
  }),
  recentGameplayJournal: publicProcedure
    .input(scope.extend({ beforeSequence: z.number().int().positive().optional() }))
    .query(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await productContext(ctx);
      return result(
        await createCampaignGameplayStore(db).journal(
          token,
          input.campaignId,
          input.beforeSequence ?? Number.MAX_SAFE_INTEGER,
          new Date(),
          "before",
        ),
      );
    }),
  gameplayJournal: publicProcedure
    .input(scope.extend({ afterSequence: z.number().int().min(0).default(0) }))
    .query(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await productContext(ctx);
      return result(
        await createCampaignGameplayStore(db).journal(
          token,
          input.campaignId,
          input.afterSequence,
          new Date(),
        ),
      );
    }),
  persistencePreview: publicProcedure.query(async ({ ctx }) => {
    requirePersistencePreview(ctx);
    const { db, token } = await productContext(ctx);
    if (!(await createCampaignMembershipActions(db).hasSession(token, new Date())))
      throw new TRPCError({ code: "UNAUTHORIZED" });
    return true;
  }),
  world: publicProcedure.input(scope).query(async ({ ctx, input }) => {
    requirePersistencePreview(ctx);
    const { db, token } = await productContext(ctx);
    return result(
      await createCampaignPersistenceStore(db).readWorld(token, input.campaignId, new Date()),
    );
  }),
  saveWorld: publicProcedure
    .input(
      scope.extend({
        revision: z.number().int().min(0).max(2147483646),
        world: campaignWorldSchema,
      }),
    )
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const store = createCampaignPersistenceStore(db);
      const saved = await store.saveWorld(
        token,
        input.campaignId,
        input.revision,
        input.world,
        new Date(),
      );
      if (saved) {
        publishCampaignLive(ctx, input.campaignId, "campaign");
        return saved;
      }
      const current = await store.readWorld(token, input.campaignId, new Date());
      if (!current?.canEdit) throw new TRPCError({ code: "NOT_FOUND" });
      throw new TRPCError({ code: "CONFLICT", message: "Reload the world before saving changes." });
    }),
  create: publicProcedure.input(newCampaignSchema).mutation(async ({ ctx, input }) => {
    requirePersistencePreview(ctx);
    const { db, token } = await mutationContext(ctx);
    return result(
      await createCampaignPersistenceStore(db).createCampaign(token, input, new Date()),
    );
  }),
  ruleset: publicProcedure.input(scope).query(async ({ ctx, input }) => {
    requirePersistencePreview(ctx);
    const { db, token } = await productContext(ctx);
    return result(
      await createCampaignPersistenceStore(db).ruleset(token, input.campaignId, new Date()),
    );
  }),
  list: publicProcedure
    .input(z.strictObject({ after: id.optional() }))
    .query(async ({ ctx, input }) => {
      const { db, token } = await productContext(ctx);
      return result(
        await createProductAuthorization(db).listCampaigns(token, input.after ?? "", new Date()),
      );
    }),
  get: publicProcedure.input(scope).query(async ({ ctx, input }) => {
    const { db, token } = await productContext(ctx);
    return result(
      await createProductAuthorization(db).campaign(token, input.campaignId, new Date()),
    );
  }),
  access: publicProcedure.input(scope).query(async ({ ctx, input }) => {
    const { db, token } = await productContext(ctx);
    return result(
      await createAuthorizationStore(db).readOwnCampaignAccess(
        token,
        input.campaignId,
        new Date(),
        campaignRelease,
      ),
    );
  }),
  offer: publicProcedure.input(scope).query(async ({ ctx, input }) => {
    const { db, token } = await productContext(ctx);
    return result(
      await createCampaignAuthorizationActions(db).pendingOffer(
        token,
        input.campaignId,
        new Date(),
        campaignRelease,
      ),
    );
  }),
  history: publicProcedure.input(scope).query(async ({ ctx, input }) => {
    const { db, token } = await productContext(ctx);
    return createCampaignAuthorizationActions(db).ownHistory(
      token,
      input.campaignId,
      new Date(),
      campaignRelease,
    );
  }),
  disputes: publicProcedure.input(scope).query(async ({ ctx, input }) => {
    const { db, token } = await productContext(ctx);
    return createCampaignMembershipActions(db).disputes(
      token,
      input.campaignId,
      new Date(),
      campaignRelease,
    );
  }),
  inbox: publicProcedure.query(async ({ ctx }) => {
    const { db, token } = await productContext(ctx);
    return createCampaignMembershipActions(db).inbox(token, new Date(), campaignRelease);
  }),
  changeRole: publicProcedure
    .input(scope.extend({ command: campaignAuthorizationCommand }))
    .mutation(async ({ ctx, input }) => {
      const { db, token } = await mutationContext(ctx);
      return result(
        await createCampaignAuthorizationActions(db).execute(
          token,
          input.campaignId,
          input.command,
          new Date(),
          campaignRelease,
        ),
      );
    }),
  changeMembership: publicProcedure
    .input(scope.extend({ command: campaignMembershipCommand }))
    .mutation(async ({ ctx, input }) => {
      const { db, token } = await mutationContext(ctx);
      return result(
        await createCampaignMembershipActions(db).execute(
          token,
          input.campaignId,
          input.command,
          new Date(),
          campaignRelease,
        ),
      );
    }),
});

export const characterProductRouter = router({
  create: publicProcedure
    .input(scope.extend(newCharacterSchema.shape))
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      return result(
        await createCampaignPersistenceStore(db).createCharacter(
          token,
          input.campaignId,
          { name: input.name },
          new Date(),
        ),
      );
    }),
  sheet: publicProcedure.input(scope.extend({ characterId: id })).query(async ({ ctx, input }) => {
    requirePersistencePreview(ctx);
    const { db, token } = await productContext(ctx);
    return result(
      await createCampaignPersistenceStore(db).readSheet(
        token,
        input.campaignId,
        input.characterId,
        new Date(),
      ),
    );
  }),
  entity: publicProcedure.input(scope.extend({ characterId: id })).query(async ({ ctx, input }) => {
    requirePersistencePreview(ctx);
    const { db, token } = await productContext(ctx);
    const stored = result(
      await createCampaignPersistenceStore(db).readSheet(
        token,
        input.campaignId,
        input.characterId,
        new Date(),
        true,
      ),
    );
    const entity = projectD20Character({
      id: input.characterId,
      name: stored.characterName ?? "Character sheet",
      revision: stored.revision,
      ruleset: {
        system: stored.system,
        rulesetVersion: stored.rulesetVersion,
        sheetVersion: stored.sheetVersion,
      },
      sheet: stored.sheet,
    });
    if (!entity)
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: "Character entity is unavailable.",
      });
    return entity;
  }),
  experienceTable: publicProcedure
    .input(scope.extend({ characterId: id }))
    .query(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await productContext(ctx);
      const stored = result(
        await createCampaignPersistenceStore(db).readSheet(
          token,
          input.campaignId,
          input.characterId,
          new Date(),
        ),
      );
      const pin = {
        system: stored.system,
        rulesetVersion: stored.rulesetVersion,
        sheetVersion: stored.sheetVersion,
      };
      const progression = campaignProgressionEngine.evaluate(pin, stored.sheet.experience);
      const table = campaignProgressionEngine.table(pin);
      if (!progression || !table)
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Progression table is unavailable.",
        });
      return { revision: stored.revision, pin, progression, table };
    }),
  evaluateSheet: publicProcedure
    .input(scope.extend({ characterId: id }))
    .query(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await productContext(ctx);
      const stored = result(
        await createCampaignPersistenceStore(db).readSheet(
          token,
          input.campaignId,
          input.characterId,
          new Date(),
        ),
      );
      const evaluation = campaignRulesEngine.evaluate(
        {
          system: stored.system,
          rulesetVersion: stored.rulesetVersion,
          sheetVersion: stored.sheetVersion,
        },
        stored.sheet,
      );
      if (!evaluation)
        throw new TRPCError({
          code: "PRECONDITION_FAILED",
          message: "Ruleset version is unavailable.",
        });
      return { revision: stored.revision, ...evaluation };
    }),
  saveSheet: publicProcedure
    .input(
      scope.extend({
        characterId: id,
        revision: z.number().int().min(1).max(2147483646),
        sheet: characterSheetSchema,
      }),
    )
    .mutation(async ({ ctx, input }) => {
      requirePersistencePreview(ctx);
      const { db, token } = await mutationContext(ctx);
      const saved = await createCampaignPersistenceStore(db).saveSheet(
        token,
        input.campaignId,
        input.characterId,
        input.revision,
        input.sheet,
        new Date(),
      );
      if (saved.state === "missing") throw new TRPCError({ code: "NOT_FOUND" });
      if (saved.state === "invalid")
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "Sheet does not match the campaign ruleset.",
        });
      if (saved.state === "conflict")
        throw new TRPCError({
          code: "CONFLICT",
          message: "Reload the latest sheet before saving.",
        });
      publishCampaignLive(ctx, input.campaignId, { characterId: input.characterId });
      return saved;
    }),
  listOwn: publicProcedure.input(page).query(async ({ ctx, input }) => {
    const { db, token } = await productContext(ctx);
    return result(
      await createProductAuthorization(db).ownCharacters(
        token,
        input.campaignId,
        input.after ?? "",
        new Date(),
      ),
    );
  }),
});

export const inventoryProductRouter = router({
  coins: publicProcedure.input(scope.extend({ characterId: id })).query(async ({ ctx, input }) => {
    requirePersistencePreview(ctx);
    const { db, token } = await productContext(ctx);
    return result(
      await createCampaignGameplayStore(db).coins(
        token,
        input.campaignId,
        input.characterId,
        new Date(),
      ),
    );
  }),

  list: publicProcedure.input(page.extend({ characterId: id })).query(async ({ ctx, input }) => {
    const { db, token } = await productContext(ctx);
    return result(
      await createProductAuthorization(db).inventory(
        token,
        input.campaignId,
        input.characterId,
        input.after ?? "",
        new Date(),
      ),
    );
  }),
});

export const authorityProductRouter = router({
  csrf: publicProcedure.mutation(async ({ ctx }) => {
    const { db, token } = await mutationContext(ctx, true);
    if (!(await createCampaignMembershipActions(db).hasSession(token, new Date())))
      throw new TRPCError({ code: "UNAUTHORIZED" });
    return { csrfToken: await browserSessionCsrf(token, purpose) };
  }),
  canManageStaff: publicProcedure.query(async ({ ctx }) => {
    const { db, token } = await productContext(ctx);
    if (!(await createCampaignMembershipActions(db).hasSession(token, new Date())))
      throw new TRPCError({ code: "UNAUTHORIZED" });
    return await createAuthorizationStore(db).allowsStaff(
      token,
      "manage-staff-roles",
      new Date(),
      staffRelease,
    );
  }),
  staffTargets: publicProcedure
    .input(z.strictObject({ after: id.optional() }))
    .query(async ({ ctx, input }) => {
      const { db, token } = await productContext(ctx);
      return result(
        await createStaffAuthorizationActions(db).listTargets(
          token,
          new Date(),
          input.after ?? "",
          staffRelease,
        ),
      );
    }),
  changeStaffRole: publicProcedure
    .input(staffAuthorizationCommand)
    .mutation(async ({ ctx, input }) => {
      const { db, token } = await mutationContext(ctx);
      return result(
        await createStaffAuthorizationActions(db).execute(token, input, new Date(), staffRelease),
      );
    }),
});
