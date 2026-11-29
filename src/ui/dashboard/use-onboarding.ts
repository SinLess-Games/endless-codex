import { useState } from "react";
import {
  defaultGuide,
  loadGuide,
  saveGuide,
  transitionGuide,
  type GuideAction,
} from "./onboarding-model";

export function useOnboarding() {
  const [initial] = useState(() => {
    try {
      return loadGuide(window.localStorage);
    } catch {
      return { preferences: defaultGuide(), warning: "Onboarding storage unavailable." };
    }
  });
  const [preferences, setPreferences] = useState(initial.preferences);
  const [warning, setWarning] = useState(initial.warning);
  function dispatch(action: GuideAction) {
    const next = transitionGuide(preferences, action);
    // Local storage is optional: the guide must never trap a user on a step.
    setPreferences(next);
    try {
      saveGuide(window.localStorage, next);
      setWarning("");
    } catch {
      setWarning("Onboarding changes apply for this session only; local storage is unavailable.");
    }
  }
  return { preferences, warning, dispatch };
}
export type OnboardingController = ReturnType<typeof useOnboarding>;
