import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

type ProgressProps = Omit<ComponentProps<"progress">, "value" | "max" | "aria-label"> & {
  label: string;
  value?: number;
  max?: number;
};

// An actual native progress element; never fabricate progress when unknown.
export function Progress({ label, value, max = 100, className, ...props }: ProgressProps) {
  const safeMax = Number.isFinite(max) && max > 0 ? max : 100;
  const safeValue =
    typeof value === "number" && Number.isFinite(value)
      ? Math.max(0, Math.min(safeMax, value))
      : undefined;
  return (
    <div className="grid min-w-0 gap-2">
      <div className="flex flex-wrap justify-between gap-2 text-sm">
        <span>{label}</span>
        <span className="font-mono tabular-nums text-muted-foreground">
          {safeValue === undefined ? "In progress" : Math.round((safeValue / safeMax) * 100) + "%"}
        </span>
      </div>
      <progress
        aria-label={label}
        max={safeMax}
        value={safeValue}
        className={cn(
          "ui-progress h-2.5 w-full overflow-hidden rounded-full border border-input",
          className,
        )}
        {...props}
      />
    </div>
  );
}
