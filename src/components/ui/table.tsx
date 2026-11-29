import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export type TableSort = { column: string; direction: "ascending" | "descending" };
export type TableColumn<T> = {
  id: string;
  heading: string;
  render: (row: T) => ReactNode;
  sortable?: boolean;
  numeric?: boolean;
};

// Presentation only. The caller owns sorting, filters, paging and authorized data.
export function DataTable<T>({
  caption,
  columns,
  rows,
  rowKey,
  sort,
  onSort,
  emptyMessage,
  className,
}: {
  caption: string;
  columns: readonly TableColumn<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  sort?: TableSort;
  onSort?: (column: string) => void;
  emptyMessage: string;
  className?: string;
}) {
  return (
    <div
      role="region"
      aria-label={caption}
      tabIndex={0}
      className={cn("min-w-0 overflow-x-auto rounded-lg border", className)}
    >
      <table className="w-full border-collapse text-sm">
        <caption className="bg-card px-3 py-3 text-start font-medium text-card-foreground">
          {caption}
        </caption>
        <thead className="bg-muted text-foreground">
          <tr>
            {columns.map((column) => {
              const active = sort?.column === column.id ? sort.direction : undefined;
              const Icon =
                active === "ascending"
                  ? ArrowUp
                  : active === "descending"
                    ? ArrowDown
                    : ArrowUpDown;
              return (
                <th
                  key={column.id}
                  scope="col"
                  aria-sort={active}
                  className={cn(
                    "border-y px-3 py-1 text-start font-semibold",
                    column.numeric && "text-end",
                  )}
                >
                  {column.sortable && onSort ? (
                    <button
                      type="button"
                      onClick={() => onSort(column.id)}
                      className={cn(
                        "inline-flex min-h-11 items-center gap-2 rounded-sm text-start hover:underline",
                        column.numeric && "justify-end",
                      )}
                    >
                      {column.heading}
                      <Icon className="size-4 shrink-0" aria-hidden="true" />
                    </button>
                  ) : (
                    column.heading
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="bg-card text-card-foreground">
          {rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="p-5 text-center text-muted-foreground">
                {emptyMessage}
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <tr key={rowKey(row)} className="border-b last:border-b-0">
                {columns.map((column) => (
                  <td
                    key={column.id}
                    className={cn(
                      "px-3 py-3 text-start",
                      column.numeric && "text-end font-mono tabular-nums",
                    )}
                  >
                    {column.render(row)}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}
