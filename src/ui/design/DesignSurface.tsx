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
  className,
  children,
  ...props
}: ComponentProps<"div"> & Partial<SurfacePreferences>) {
  const parent = useSurface();
  const preferences = {
    surface: surface ?? parent.surface,
    scheme: scheme ?? parent.scheme,
    highContrast: highContrast ?? parent.highContrast,
    reducedMotion: reducedMotion ?? parent.reducedMotion,
    direction: direction ?? parent.direction,
  };
  return (
    <SurfaceContext.Provider value={preferences}>
      <div {...props} {...surfaceAttributes(preferences)} className={cn("min-w-0", className)}>
        {children}
      </div>
    </SurfaceContext.Provider>
  );
}
