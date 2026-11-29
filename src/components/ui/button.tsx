import { cn } from "@/lib/utils";
import { cva, type VariantProps } from "class-variance-authority";
import { Slot } from "radix-ui";
import * as React from "react";
import { Tooltip } from "./tooltip";

const buttonVariants = cva(
  "group/button inline-flex shrink-0 items-center justify-center rounded-md border border-transparent bg-clip-padding text-sm font-medium text-center ui-transition select-none focus-visible:outline-2 focus-visible:outline-offset-3 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:brightness-110",
        outline:
          "border-input bg-background hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_5%)] aria-expanded:bg-secondary aria-expanded:text-secondary-foreground",
        ghost:
          "hover:bg-muted hover:text-foreground aria-expanded:bg-muted aria-expanded:text-foreground",
        destructive: "bg-destructive text-destructive-foreground hover:brightness-110",
        link: "text-primary underline underline-offset-4 hover:decoration-2",
        celestial: "ui-ornament border bg-primary text-primary-foreground hover:brightness-110",
      },
      size: {
        default:
          "min-h-11 gap-1.5 px-2.5 in-data-[slot=button-group]:rounded-md has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        xs: "h-6 gap-1 rounded-[min(var(--radius-md),8px)] px-2 text-xs in-data-[slot=button-group]:rounded-md has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-8 gap-1 rounded-[min(var(--radius-md),10px)] px-2.5 in-data-[slot=button-group]:rounded-md has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5",
        lg: "min-h-12 gap-1.5 px-2.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        icon: "size-11",
        "icon-xs":
          "size-6 rounded-[min(var(--radius-md),8px)] in-data-[slot=button-group]:rounded-md [&_svg:not([class*='size-'])]:size-3",
        "icon-sm":
          "size-8 rounded-[min(var(--radius-md),10px)] in-data-[slot=button-group]:rounded-md",
        "icon-lg": "size-12",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

// Read only visible text supplied by callers; do not infer labels from icon names.
function buttonText(children: React.ReactNode): string {
  return React.Children.toArray(children)
    .map((child) => {
      if (typeof child === "string" || typeof child === "number") return String(child);
      if (
        React.isValidElement<{ children?: React.ReactNode; "aria-hidden"?: boolean | string }>(
          child,
        ) &&
        child.props["aria-hidden"] !== true &&
        child.props["aria-hidden"] !== "true"
      )
        return buttonText(child.props.children);
      return "";
    })
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

function Button({
  className,
  variant = "default",
  size = "default",
  asChild = false,
  type = "button",
  tooltip,
  tooltipSide,
  title,
  children,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
    /** Override the automatic label, or pass false to opt out. */
    tooltip?: string | false;
    tooltipSide?: "top" | "right" | "bottom" | "left";
  }) {
  const Comp = asChild ? Slot.Root : "button";

  const hint =
    tooltip === false ||
    props.disabled ||
    props["aria-disabled"] === true ||
    props["aria-disabled"] === "true"
      ? ""
      : (tooltip ?? title ?? props["aria-label"] ?? buttonText(children)).trim();
  const element = (
    <Comp
      {...(!asChild ? { type } : {})}
      data-slot="button"
      data-variant={variant}
      data-size={size}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
      title={hint ? undefined : title}
    >
      {children}
    </Comp>
  );
  return hint ? (
    <Tooltip text={hint} side={tooltipSide}>
      {element}
    </Tooltip>
  ) : (
    element
  );
}

export { Button, buttonVariants };
