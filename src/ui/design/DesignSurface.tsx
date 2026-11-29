import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";
import {
  SurfaceContext,
  useSurface,
  surfaceAttributes,
  type SurfacePreferences,
} from "./surface-context";

export function DesignSurface({
  surface,
  scheme,
  highContrast,
  reducedMotion,
  direction,
  personalVariables,
  className,
  children,
  ...props
}: ComponentProps<"div"> & Partial<SurfacePreferences>) {
  const parent = useSurface();
  const kind = surface ?? parent.surface;
  const preferences = {
    surface: kind,
    personalVariables:
      kind === "refined" ? (personalVariables ?? parent.personalVariables) : undefined,
    scheme: scheme ?? parent.scheme,
    highContrast: highContrast ?? parent.highContrast,
    reducedMotion: reducedMotion ?? parent.reducedMotion,
    direction: direction ?? parent.direction,
  };
  return (
    <SurfaceContext.Provider value={preferences}>
      <div
        {...props}
        {...surfaceAttributes(preferences)}
        style={{ ...props.style, ...preferences.personalVariables }}
        className={cn("min-w-0", className)}
      >
        {children}
      </div>
    </SurfaceContext.Provider>
  );
}
