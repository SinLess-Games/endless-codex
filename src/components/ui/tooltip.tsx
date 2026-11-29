import { Tooltip as Primitive } from "radix-ui";
import type { ReactElement } from "react";
import { surfaceAttributes, useSurface } from "@/ui/design/surface-context";

export function Tooltip({
  children,
  text,
  side = "top",
}: {
  children: ReactElement;
  text: string;
  side?: "top" | "right" | "bottom" | "left";
}) {
  const preferences = useSurface();
  return (
    <Primitive.Provider delayDuration={400}>
      <Primitive.Root>
        <Primitive.Trigger asChild>{children}</Primitive.Trigger>
        <Primitive.Portal>
          <Primitive.Content
            {...surfaceAttributes(preferences)}
            style={preferences.personalVariables}
            data-slot="button-tooltip"
            side={side}
            sideOffset={8}
            collisionPadding={12}
            className="z-[70] w-max max-w-[min(18rem,calc(100vw-24px))] rounded-md border border-border bg-popover px-3 py-2 text-sm leading-snug break-words text-popover-foreground shadow-lg"
          >
            {text}
            <Primitive.Arrow className="fill-popover" width={12} height={6} />
          </Primitive.Content>
        </Primitive.Portal>
      </Primitive.Root>
    </Primitive.Provider>
  );
}
