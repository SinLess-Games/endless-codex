import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

// Decorative only, no focus target or semantic content. Scoped CSS disables
// ornamentation for restrained surfaces and accessibility preferences.
export function CelestialDivider({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cn("ui-celestial-divider flex items-center gap-3 text-ornament", className)}
    >
      <span className="h-px flex-1 bg-current" />
      <svg viewBox="0 0 48 24" fill="none" className="h-6 w-12" focusable="false">
        <path
          d="M24 1 28 9 36 12 28 15 24 23 20 15 12 12 20 9Z"
          stroke="currentColor"
          strokeWidth="1.4"
        />
        <path d="M2 12h7m30 0h7" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        <circle cx="24" cy="12" r="2" fill="currentColor" />
      </svg>
      <span className="h-px flex-1 bg-current" />
    </div>
  );
}

export function CelestialFrame({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn(
        "ui-celestial-frame relative min-w-0 rounded-2xl border bg-card p-5",
        className,
      )}
      {...props}
    />
  );
}

export function Reveal({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("ui-reveal", className)} {...props} />;
}
