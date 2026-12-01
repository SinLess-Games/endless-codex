import type { FeatureFlagState } from "@/shared/schemas/feature-flags";
import { createContext, useContext } from "react";
import { emptyAdventure, type AdventurePreview } from "./preview-model";
import type { PreviewEntry } from "./gameplay-model";
import { defaultGameplayTools, type GameplayTools } from "./gameplay-tools";

export interface AdventureContextValue {
  flags: readonly FeatureFlagState[];
  state: AdventurePreview;
  setState: (state: AdventurePreview) => void;
  art: Record<string, string>;
  setArtwork: (id: string, image: string | null) => void;
  entries: PreviewEntry[];
  addEntry: (entry: PreviewEntry) => void;
  tools: GameplayTools;
  diceMotion: boolean;
  updateTools: (fn: (state: GameplayTools) => GameplayTools) => void;
}
export const AdventureContext = createContext<AdventureContextValue>({
  flags: [],
  state: emptyAdventure(),
  setState: () => {},
  art: {},
  setArtwork: () => {},
  entries: [],
  addEntry: () => {},
  tools: defaultGameplayTools(),
  diceMotion: true,
  updateTools: () => {},
});
export const useAdventure = () => useContext(AdventureContext);
