import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select } from "@/components/ui/select";
import { Checkbox, Radio, Fieldset } from "@/components/ui/choice";
import { Progress } from "@/components/ui/progress";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { Disclosure } from "@/components/ui/disclosure";
import { PanelTabs, PanelTabList, PanelTab, PanelTabContent } from "@/components/ui/panel-tabs";
import { DataTable, type TableColumn, type TableSort } from "@/components/ui/table";
import { Pagination } from "@/components/ui/pagination";
import { CelestialDivider, CelestialFrame, Reveal } from "@/components/ui/celestial-ornament";
import { DesignSurface } from "./DesignSurface";
import type { ColorScheme } from "./surface-context";

const samples = [
  { id: "1", name: "Arcane Atlas", category: "Reference", pages: 28 },
  { id: "2", name: "Silver Key", category: "Artifact", pages: 8 },
  { id: "3", name: "Forgotten Gate", category: "Location", pages: 12 },
  { id: "4", name: "Moonlit Archive", category: "Reference", pages: 42 },
  { id: "5", name: "Celestial Lantern", category: "Artifact", pages: 3 },
] as const;

const columns: readonly TableColumn<(typeof samples)[number]>[] = [
  { id: "name", heading: "Name", render: (row) => row.name, sortable: true },
  { id: "category", heading: "Category", render: (row) => row.category },
  { id: "pages", heading: "Pages", render: (row) => row.pages, numeric: true, sortable: true },
];

function TablePreview() {
  const id = useId();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<TableSort>({ column: "name", direction: "ascending" });
  const [page, setPage] = useState(1);
  const pageSize = 2;
  const matching = samples.filter((row) =>
    (row.name + " " + row.category).toLowerCase().includes(query.trim().toLowerCase()),
  );
  const sorted = [...matching].sort((a, b) => {
    const comparison =
      sort.column === "pages" ? a.pages - b.pages : a.name.localeCompare(b.name, "en");
    return sort.direction === "ascending" ? comparison : -comparison;
  });
  const count = Math.max(1, Math.ceil(sorted.length / pageSize));
  const current = Math.min(page, count);
  return (
    <div className="grid min-w-0 gap-3">
      <Label htmlFor={id}>Filter sample records</Label>
      <Input
        id={id}
        type="search"
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setPage(1);
        }}
      />
      <DataTable
        caption="Illustrative reference records"
        columns={columns}
        rows={sorted.slice((current - 1) * pageSize, current * pageSize)}
        rowKey={(row) => row.id}
        sort={sort}
        onSort={(column) => {
          setSort((previous) => ({
            column,
            direction:
              previous.column === column && previous.direction === "ascending"
                ? "descending"
                : "ascending",
          }));
          setPage(1);
        }}
        emptyMessage="No matching records."
      />
      <Pagination
        page={current}
        pageCount={count}
        onPageChange={setPage}
        label="Sample record pages"
      />
    </div>
  );
}

function FormPreview() {
  const id = useId();
  const [submitted, setSubmitted] = useState(false);
  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        setSubmitted(true);
      }}
      onChange={() => setSubmitted(false)}
    >
      <div className="grid gap-2">
        <Label htmlFor={id + "-system"}>Sample presentation</Label>
        <Select id={id + "-system"} name="presentation" defaultValue="narrative">
          <option value="narrative">Narrative</option>
          <option value="tactical">Tactical</option>
          <option value="hybrid">Hybrid</option>
        </Select>
      </div>
      <div className="grid gap-2">
        <Label htmlFor={id + "-notes"}>Preview notes</Label>
        <Textarea
          id={id + "-notes"}
          name="notes"
          placeholder="Write a few words…"
          maxLength={500}
          required
        />
      </div>
      <Fieldset legend="Media preview">
        <Checkbox name="illustrations" label="Illustrations" defaultChecked />
        <Checkbox name="captions" label="Captions" />
        <Checkbox name="unavailable" label="Unavailable sample" disabled />
      </Fieldset>
      <Fieldset legend="Display density">
        <Radio name={id + "-density"} label="Comfortable" value="comfortable" defaultChecked />
        <Radio name={id + "-density"} label="Compact" value="compact" />
      </Fieldset>
      <Button type="submit">Apply preview choices</Button>
      <p role="status" className="text-sm text-muted-foreground">
        {submitted ? "Preview choices applied locally." : "Nothing is saved or sent."}
      </p>
    </form>
  );
}

export function ExtendedComponentPreview({ scheme }: { scheme: ColorScheme }) {
  return (
    <section id="extended-components" aria-labelledby="extended-heading" className="space-y-4">
      <header className="space-y-2">
        <h2 id="extended-heading" className="font-heading text-2xl font-semibold">
          Extended components
        </h2>
        <p className="text-sm text-muted-foreground">
          Interactive samples for future pages. All records and progress are fictional.
        </p>
      </header>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <DesignSurface
          surface="refined"
          scheme={scheme}
          data-testid="extended-forms"
          className="ui-section grid gap-4 rounded-2xl border"
        >
          <h3 className="font-heading text-xl font-semibold">Forms and preferences</h3>
          <FormPreview />
        </DesignSurface>
        <DesignSurface
          surface="professional"
          scheme={scheme}
          data-testid="extended-table"
          className="ui-section grid gap-4 rounded-2xl border"
        >
          <h3 className="font-heading text-xl font-semibold">Tabular information</h3>
          <TablePreview />
        </DesignSurface>
        <DesignSurface
          surface="refined"
          scheme={scheme}
          data-testid="extended-navigation"
          className="ui-section grid gap-4 rounded-2xl border"
        >
          <h3 className="font-heading text-xl font-semibold">Contextual navigation</h3>
          <Breadcrumb
            items={[
              { label: "Gallery", href: "#root" },
              { label: "Extended components", current: true },
            ]}
          />
          <PanelTabs defaultValue="overview">
            <PanelTabList aria-label="Sample panel tabs">
              <PanelTab value="overview">Overview</PanelTab>
              <PanelTab value="details">Details</PanelTab>
            </PanelTabList>
            <PanelTabContent value="overview">Overview of a local sample panel.</PanelTabContent>
            <PanelTabContent value="details">Details of a local sample panel.</PanelTabContent>
          </PanelTabs>
          <Disclosure heading="More sample information">
            Expandable content uses the native disclosure element.
          </Disclosure>
          <Progress label="Sample progress" value={65} />
        </DesignSurface>
        <DesignSurface
          surface="cinematic"
          data-testid="extended-ornaments"
          className="ui-section grid gap-4 rounded-2xl border"
        >
          <h3 className="font-heading text-xl font-semibold">Celestial ornamentation</h3>
          <Reveal data-testid="celestial-reveal">
            <CelestialFrame>
              <CelestialDivider />
              <p className="my-4 text-center font-display text-3xl leading-tight">
                A gateway to infinite worlds
              </p>
              <CelestialDivider />
            </CelestialFrame>
          </Reveal>
          <DesignSurface
            surface="professional"
            scheme={scheme}
            data-testid="nested-professional"
            className="rounded-lg border p-3"
          >
            <CelestialFrame>
              <CelestialDivider />
              <p className="font-display text-sm">
                Nested professional surface: decoration removed.
              </p>
            </CelestialFrame>
          </DesignSurface>
        </DesignSurface>
      </div>
    </section>
  );
}
