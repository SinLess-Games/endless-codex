import type { ComponentProps } from "react";
import { DesignSurface } from "@/ui/design/DesignSurface";
import { themeVariables } from "./theme-engine";
import type { PersonalTheme, ThemeAccessibility } from "@/shared/schemas/personal-theme";
import { cn } from "@/lib/utils";

type Props = Omit<
  ComponentProps<typeof DesignSurface>,
  "surface" | "scheme" | "personalVariables" | "highContrast" | "reducedMotion"
> & {
  theme: PersonalTheme;
  access: ThemeAccessibility;
};

/** Shared player-only runtime for the future application shell and previews. */
export function PersonalThemeSurface({ theme, access, className, ...props }: Props) {
  return (
    <DesignSurface
      {...props}
      surface="refined"
      scheme={theme.scheme}
      highContrast={access.highContrast}
      reducedMotion={access.reducedMotion || access.lowStimulation}
      personalVariables={themeVariables(theme, access)}
      className={cn("personal-theme-stage", className)}
    />
  );
}
