import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

// Native select retains the platform's keyboard and touch behavior.
export function Select({ className, ...props }: ComponentProps<"select">) {
  return (
    <select
      data-slot="select"
      className={cn(
        "ui-transition min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-base text-foreground aria-invalid:border-destructive disabled:cursor-not-allowed disabled:opacity-60",
        className,
      )}
      {...props}
    />
  );
}
