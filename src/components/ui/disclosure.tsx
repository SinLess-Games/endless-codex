import { ChevronDown } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

export function Disclosure({
  heading,
  children,
  className,
  ...props
}: ComponentProps<"details"> & { heading: ReactNode }) {
  return (
    <details className={cn("group min-w-0 rounded-lg border bg-card", className)} {...props}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 rounded-md px-3 py-2 font-medium [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">{heading}</span>
        <ChevronDown
          aria-hidden="true"
          className="ui-transition size-4 shrink-0 text-muted-foreground group-open:rotate-180"
        />
      </summary>
      <div className="border-t p-3 text-sm leading-relaxed text-muted-foreground">{children}</div>
    </details>
  );
}
