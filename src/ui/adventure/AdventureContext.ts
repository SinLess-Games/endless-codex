import { createContext, useContext } from "react";
import { emptyAdventure, type AdventurePreview } from "./preview-model";
import type { PreviewEntry } from "./gameplay-model";

export interface AdventureContextValue {
  state: AdventurePreview;
  setState: (state: AdventurePreview) => void;
  art: Record<string, string>;
  setArtwork: (id: string, image: string) => void;
  entries: PreviewEntry[];
  addEntry: (entry: PreviewEntry) => void;
}
export const AdventureContext = createContext<AdventureContextValue>({
  state: emptyAdventure(),
  setState: () => {},
  art: {},
  setArtwork: () => {},
  entries: [],
  addEntry: () => {},
});
export const useAdventure = () => useContext(AdventureContext);
