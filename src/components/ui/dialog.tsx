import { Dialog as Primitive } from "radix-ui";
import { X } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { Tooltip } from "./tooltip";
import { cn } from "@/lib/utils";
import { surfaceAttributes, useSurface } from "@/ui/design/surface-context";

export const Dialog = Primitive.Root;
export const DialogTrigger = Primitive.Trigger;
export const DialogClose = Primitive.Close;

export function DialogContent({
  heading,
  description,
  children,
  className,
  ...props
}: ComponentProps<typeof Primitive.Content> & { heading: string; description: ReactNode }) {
  const preferences = useSurface();
  return (
    <Primitive.Portal>
      <Primitive.Overlay className="fixed inset-0 z-40 bg-black/70" />
      <Primitive.Content
        {...props}
        {...surfaceAttributes(preferences)}
        style={{ ...props.style, ...preferences.personalVariables }}
        className={cn(
          "fixed inset-inline-0 top-1/2 z-50 mx-auto grid max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg -translate-y-1/2 gap-4 overflow-y-auto rounded-xl border bg-card p-5 text-card-foreground shadow-xl",
          className,
        )}
      >
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0 space-y-2">
            <Primitive.Title className="font-heading text-xl font-semibold">
              {heading}
            </Primitive.Title>
            <Primitive.Description className="text-sm leading-relaxed text-muted-foreground">
              {description}
            </Primitive.Description>
          </div>
          <Tooltip text="Close dialog">
            <Primitive.Close
              aria-label="Close dialog"
              className="inline-flex size-11 shrink-0 items-center justify-center rounded-md hover:bg-muted"
            >
              <X className="size-5" aria-hidden="true" />
            </Primitive.Close>
          </Tooltip>
        </header>
        {children}
      </Primitive.Content>
    </Primitive.Portal>
  );
}
