import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function EmptyState({
  icon,
  heading,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  heading: string;
  description: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "grid justify-items-center gap-3 rounded-xl border border-dashed bg-card p-6 text-center",
        className,
      )}
    >
      {icon && (
        <div aria-hidden="true" className="text-ornament">
          {icon}
        </div>
      )}
      <p className="font-heading text-lg font-semibold text-card-foreground">{heading}</p>
      <p className="max-w-prose text-sm leading-relaxed text-muted-foreground">{description}</p>
      {action}
    </div>
  );
}
