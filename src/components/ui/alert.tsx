import type { ComponentProps } from "react";
import { AlertCircle, CheckCircle2, Info, TriangleAlert } from "lucide-react";
import { cn } from "@/lib/utils";

const tones = {
  info: { icon: Info, className: "border-info text-info" },
  success: { icon: CheckCircle2, className: "border-success text-success" },
  warning: { icon: TriangleAlert, className: "border-warning text-warning" },
  danger: { icon: AlertCircle, className: "border-destructive text-destructive" },
};

export function Alert({
  tone = "info",
  heading,
  className,
  children,
  ...props
}: ComponentProps<"div"> & { tone?: keyof typeof tones; heading: string }) {
  const { icon: Icon, className: toneClass } = tones[tone];
  return (
    <div
      data-slot="alert"
      className={cn("flex items-start gap-3 rounded-lg border bg-card p-4", toneClass, className)}
      {...props}
    >
      <Icon className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
      <div className="min-w-0 space-y-1">
        <p className="font-semibold">{heading}</p>
        <div className="text-sm leading-relaxed text-card-foreground">{children}</div>
      </div>
    </div>
  );
}
