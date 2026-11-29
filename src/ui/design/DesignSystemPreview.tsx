import { useId, useState } from "react";
import { BookOpen, Sparkles, ShieldCheck, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label, FieldMessage } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogTrigger, DialogClose } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/empty-state";
import { ExtendedComponentPreview } from "./ExtendedComponentPreview";
import { DesignSurface } from "./DesignSurface";
import type { SurfaceKind, ColorScheme } from "./surface-context";

const examples = [
  {
    surface: "cinematic",
    label: "Celestial Cinematic",
    heading: "Forge Infinite Adventures",
    description: "Ornate accents and dramatic display typography for the public website.",
    icon: Sparkles,
  },
  {
    surface: "refined",
    label: "Celestial Refined",
    heading: "Your next chapter",
    description: "Clear, comfortable surfaces for long roleplaying sessions.",
    icon: BookOpen,
  },
  {
    surface: "professional",
    label: "Professional",
    heading: "Platform overview",
    description: "Neutral surfaces and crisp controls for the administration console.",
    icon: ShieldCheck,
  },
] as const;

function SurfaceExample({ surface, scheme }: { surface: SurfaceKind; scheme: ColorScheme }) {
  const example = examples.find((item) => item.surface === surface) ?? examples[1];
  const id = useId();
  const [enabled, setEnabled] = useState(false);
  const [name, setName] = useState("");
  const Icon = example.icon;
  const invalid = name.length > 0 && name.length < 3;
  return (
    <DesignSurface
      surface={surface}
      scheme={scheme}
      className="ui-section grid content-start gap-5 rounded-2xl border"
      data-testid={surface}
    >
      <header className="grid gap-3">
        <div className="flex flex-wrap items-center gap-2 text-ornament">
          <Icon aria-hidden="true" className="size-6" />
          <span className="text-xs font-semibold tracking-widest uppercase">{example.label}</span>
        </div>
        <h2 className="font-heading text-3xl leading-tight font-semibold">{example.heading}</h2>
        <p className="text-sm leading-relaxed text-muted-foreground">{example.description}</p>
      </header>
      <Card className={surface === "cinematic" ? "ui-ornament" : undefined}>
        <CardHeader>
          <CardTitle>Component samples</CardTitle>
          <CardDescription>Shared controls, scoped semantic colors.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5">
          <div className="flex flex-wrap gap-2">
            <Button variant={surface === "cinematic" ? "celestial" : "default"}>Primary</Button>
            <Button variant="outline">Outline</Button>
            <Button variant="secondary">Secondary</Button>
            <Button variant="destructive">Destructive</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="link">Link style</Button>
            <Button disabled>Disabled</Button>
          </div>
          <div className="flex flex-wrap gap-2">
            <Badge tone="neutral">Draft</Badge>
            <Badge tone="success">Success</Badge>
            <Badge tone="warning">Warning</Badge>
            <Badge tone="danger">Error</Badge>
            <Badge tone="info">Information</Badge>
          </div>
          <div className="grid gap-2">
            <Label htmlFor={id + "-name"}>Example name</Label>
            <Input
              id={id + "-name"}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Enter a name"
              aria-invalid={invalid}
              aria-describedby={id + "-hint"}
            />
            <FieldMessage id={id + "-hint"} className={invalid ? "text-destructive" : undefined}>
              {invalid ? "Enter at least three characters." : "This value remains in the preview."}
            </FieldMessage>
          </div>
          <div className="flex min-h-11 items-center justify-between gap-3">
            <Label htmlFor={id + "-switch"}>Example preference</Label>
            <Switch id={id + "-switch"} checked={enabled} onCheckedChange={setEnabled} />
          </div>
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="outline">Open dialog</Button>
            </DialogTrigger>
            <DialogContent
              heading="Component preview dialog"
              description="This dialog retains its parent surface, even when rendered in a portal."
            >
              <DialogClose asChild>
                <Button>Done</Button>
              </DialogClose>
            </DialogContent>
          </Dialog>
        </CardContent>
      </Card>
      <Alert tone="info" heading="Illustrative preview">
        No campaign, account or administrative data is loaded.
      </Alert>
      <EmptyState
        icon={<Icon className="size-7" />}
        heading="Nothing here yet"
        description="A consistent empty state without fabricated records."
      />
      <p className="ui-reading font-narrative text-base leading-relaxed text-foreground">
        Beneath a fractured moon, the old sanctuary waits in silence.
      </p>
      <p className="font-mono text-sm text-muted-foreground">1d20 + 5 · 23</p>
    </DesignSurface>
  );
}

export function DesignSystemPreview() {
  const [light, setLight] = useState(false);
  const [contrast, setContrast] = useState(false);
  const [motion, setMotion] = useState(false);
  const [rtl, setRtl] = useState(false);
  return (
    <DesignSurface
      highContrast={contrast}
      reducedMotion={motion}
      direction={rtl ? "rtl" : "ltr"}
      className="min-h-screen"
    >
      <main className="ui-section mx-auto max-w-[100rem] space-y-8">
        <header className="space-y-3">
          <div className="flex items-center gap-2 text-ornament">
            <Settings2 aria-hidden="true" className="size-5" />
            <span className="text-sm">Endless Codex / Development</span>
          </div>
          <h1 className="font-display text-4xl leading-tight font-semibold sm:text-5xl">
            The Celestial Design System
          </h1>
          <p className="max-w-prose leading-relaxed text-muted-foreground">
            Phase 3.2 · Local component gallery. This is not the public landing page or a
            functioning game.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" aria-pressed={light} onClick={() => setLight(!light)}>
              Light application surfaces
            </Button>
            <Button
              variant="outline"
              aria-pressed={contrast}
              onClick={() => setContrast(!contrast)}
            >
              High contrast borders
            </Button>
            <Button variant="outline" aria-pressed={motion} onClick={() => setMotion(!motion)}>
              Reduced motion
            </Button>
            <Button variant="outline" aria-pressed={rtl} onClick={() => setRtl(!rtl)}>
              Right-to-left preview
            </Button>
          </div>
        </header>
        <div className="grid items-start gap-4 lg:grid-cols-3">
          {examples.map(({ surface }) => (
            <SurfaceExample key={surface} surface={surface} scheme={light ? "light" : "dark"} />
          ))}
        </div>
        <ExtendedComponentPreview scheme={light ? "light" : "dark"} />
      </main>
    </DesignSurface>
  );
}
