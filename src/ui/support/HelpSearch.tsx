import { useState } from "react";
import { Input } from "@/components/ui/input";
import { useQuery } from "@tanstack/react-query";
import { findHelp, publicHelpOptions } from "./help-topics";

export function HelpSearch() {
  const [query, setQuery] = useState("");
  const catalog = useQuery(publicHelpOptions);
  const matches = findHelp(query, catalog.data);
  return (
    <section
      className="grid gap-3 rounded-xl border bg-card p-4 text-card-foreground"
      aria-labelledby="help-search-heading"
    >
      <h2 id="help-search-heading" className="font-heading text-xl font-semibold">
        Search help topics
      </h2>
      <label className="grid gap-1">
        Search help
        <Input value={query} onChange={(e) => setQuery(e.target.value)} maxLength={120} />
      </label>
      <p role="status">{matches.length} matching topics</p>
      {matches.map((topic) => (
        <details key={topic.title} className="rounded-md border p-3">
          <summary className="cursor-pointer font-semibold">{topic.title}</summary>
          <p className="mt-2">{topic.text}</p>
        </details>
      ))}
      {!matches.length && <p>No matching topics. Try another search or visit Community.</p>}
      <p>
        AI support, ticket submission and human escalation are not connected. Do not post private
        account information in public community channels.
      </p>
    </section>
  );
}
