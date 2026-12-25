import { createRulesEngine } from "./engine";
import { dnd35Rules } from "./dnd35";
import { pathfinder2eRules } from "./pathfinder2e";

export const campaignRulesEngine = createRulesEngine([dnd35Rules, pathfinder2eRules]);
