import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

type ChoiceProps = Omit<ComponentProps<"input">, "type" | "children"> & { label: ReactNode };

function Choice({
  label,
  className,
  type,
  ...props
}: ChoiceProps & { type: "checkbox" | "radio" }) {
  return (
    <label
      className={cn(
        "flex min-h-11 cursor-pointer items-center gap-3 rounded-md px-2 py-1 text-sm text-foreground has-disabled:cursor-not-allowed has-disabled:opacity-60",
        className,
      )}
    >
      <input type={type} className="ui-choice size-5 shrink-0 accent-primary" {...props} />
      <span className="min-w-0">{label}</span>
    </label>
  );
}

export function Checkbox(props: ChoiceProps) {
  return <Choice type="checkbox" {...props} />;
}

export function Radio(props: ChoiceProps) {
  return <Choice type="radio" {...props} />;
}

export function Fieldset({
  legend,
  children,
  className,
  ...props
}: ComponentProps<"fieldset"> & { legend: string }) {
  return (
    <fieldset className={cn("min-w-0 space-y-1 rounded-lg border p-3", className)} {...props}>
      <legend className="px-1 text-sm font-medium">{legend}</legend>
      {children}
    </fieldset>
  );
}
