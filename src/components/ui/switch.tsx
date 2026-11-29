import { Switch as Primitive } from "radix-ui";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export function Switch({ className, ...props }: ComponentProps<typeof Primitive.Root>) {
  return (
    <Primitive.Root
      data-slot="switch"
      className={cn(
        "ui-transition relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border border-input bg-muted px-1 data-[state=checked]:border-primary data-[state=checked]:bg-primary disabled:cursor-not-allowed disabled:opacity-60 before:absolute before:inset-y-[-9px] before:inset-x-0 before:content-['']",
        className,
      )}
      {...props}
    >
      <Primitive.Thumb className="ui-transition size-5 rounded-full bg-foreground data-[state=checked]:bg-primary-foreground data-[state=checked]:translate-x-5 rtl:data-[state=checked]:-translate-x-5" />
    </Primitive.Root>
  );
}
