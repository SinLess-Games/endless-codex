import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type BreadcrumbItem =
  { label: string; href: string; current?: never } | { label: string; current: true; href?: never };

export function Breadcrumb({
  label = "Breadcrumb",
  items,
  className,
  separator,
}: {
  label?: string;
  items: readonly BreadcrumbItem[];
  className?: string;
  separator?: ReactNode;
}) {
  return (
    <nav aria-label={label} className={className}>
      <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        {items.map((item, index) => (
          <li key={index} className="flex min-w-0 items-center gap-2">
            {index > 0 && (
              <span aria-hidden="true" className="text-muted-foreground">
                {separator ?? <ChevronRight className="size-4 rtl:rotate-180" />}
              </span>
            )}
            {item.current ? (
              <span aria-current="page" className="font-medium text-foreground">
                {item.label}
              </span>
            ) : (
              <a
                href={item.href}
                className={cn(
                  "inline-flex min-h-11 items-center rounded-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline",
                )}
              >
                {item.label}
              </a>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
