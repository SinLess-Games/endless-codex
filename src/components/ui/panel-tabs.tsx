import { Tabs } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";
import { useSurface } from "@/ui/design/surface-context";

export function PanelTabs(props: ComponentProps<typeof Tabs.Root>) {
  const { direction } = useSurface();
  return <Tabs.Root dir={direction} {...props} />;
}

export function PanelTabList({ className, ...props }: ComponentProps<typeof Tabs.List>) {
  return (
    <Tabs.List
      className={cn("flex min-w-0 flex-wrap gap-1 rounded-lg border bg-muted p-1", className)}
      {...props}
    />
  );
}

export function PanelTab({ className, ...props }: ComponentProps<typeof Tabs.Trigger>) {
  return (
    <Tabs.Trigger
      className={cn(
        "ui-transition min-h-11 rounded-md border border-transparent px-3 py-2 text-sm font-medium text-muted-foreground hover:text-foreground data-[state=active]:border-input data-[state=active]:bg-card data-[state=active]:text-foreground disabled:opacity-50",
        className,
      )}
      {...props}
    />
  );
}

export function PanelTabContent({ className, ...props }: ComponentProps<typeof Tabs.Content>) {
  return (
    <Tabs.Content
      className={cn("min-w-0 rounded-md py-3 text-sm leading-relaxed", className)}
      {...props}
    />
  );
}
