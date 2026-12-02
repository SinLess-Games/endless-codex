import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DataTable, type TableColumn, type TableSort } from "@/components/ui/table";
import { Pagination } from "@/components/ui/pagination";
import { privateReadOptions } from "@/ui/data/private-cache";
import type { PrivateScope } from "@/ui/data/resource-model";
import {
  adminRequirements,
  adminRowsSchema,
  type AdminRow,
  type OptionalAdminSection,
} from "./admin-preview-model";

const columns: readonly TableColumn<AdminRow>[] = [
  { id: "capability", heading: "Capability", render: (row) => row.capability, sortable: true },
  { id: "status", heading: "Status", render: (row) => row.status, sortable: true },
  { id: "requirement", heading: "Release requirement", render: (row) => row.requirement },
];

export function AdminSectionPreview({
  section,
  scope,
}: {
  section: OptionalAdminSection;
  scope: PrivateScope;
}) {
  const [filter, setFilter] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState<TableSort>({ column: "capability", direction: "ascending" });
  const [page, setPage] = useState(1);
  // Static local requirements, not a service call or a cache of privileged data.
  // The same scoped policy will be reusable for approved, validated server reads.
  const query = useQuery(
    privateReadOptions(scope, "admin-" + section, adminRowsSchema, async (signal) => {
      signal.throwIfAborted();
      return adminRequirements(section);
    }),
  );
  const rows = (query.data ?? [])
    .filter(
      (row) =>
        (!status || row.status === status) &&
        [row.capability, row.status, row.requirement]
          .join(" ")
          .toLowerCase()
          .includes(filter.trim().toLowerCase()),
    )
    .sort((a, b) => {
      const key = sort.column === "status" ? "status" : "capability";
      const order = a[key].localeCompare(b[key], "en");
      return sort.direction === "ascending" ? order : -order;
    });
  const size = 3;
  const count = Math.max(1, Math.ceil(rows.length / size));
  const current = Math.min(page, count);
  return (
    <div className="grid min-w-0 gap-3">
      <p className="rounded border border-dashed p-3">
        No authorized data source. This is a checklist of planned capabilities, not operational
        records. Read and write operations against real services are disabled.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="grid min-w-0 flex-1 gap-1">
          Filter capability requirements
          <Input
            type="search"
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setPage(1);
            }}
          />
        </label>
        <label className="grid gap-1">
          Requirement status
          <select
            className="min-h-11 rounded border bg-background p-2"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All statuses</option>
            <option>Not connected</option>
            <option>Review required</option>
          </select>
        </label>
        <Button variant="outline" disabled={query.isFetching} onClick={() => void query.refetch()}>
          Refresh preview
        </Button>
      </div>
      <p role="status">
        {query.isFetching
          ? "Loading local requirements…"
          : query.isError
            ? "Preview refresh failed. Retry available."
            : "Local requirements only · " + rows.length + " matching entries"}
      </p>
      <DataTable
        caption="Capability requirements"
        columns={columns}
        rows={rows.slice((current - 1) * size, current * size)}
        rowKey={(row) => row.id}
        sort={sort}
        onSort={(column) => {
          setSort((old) => ({
            column,
            direction:
              old.column === column && old.direction === "ascending" ? "descending" : "ascending",
          }));
          setPage(1);
        }}
        emptyMessage={
          query.isPending
            ? "Loading local checklist."
            : query.isError
              ? "Local checklist unavailable."
              : "No matching requirements."
        }
      />
      <Pagination
        page={current}
        pageCount={count}
        onPageChange={setPage}
        label="Capability requirement pages"
      />
      <Button disabled className="justify-self-start">
        Execute privileged operation (unavailable)
      </Button>
    </div>
  );
}
