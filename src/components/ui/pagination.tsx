import { Button } from "./button";

export function Pagination({
  page,
  pageCount,
  onPageChange,
  label = "Pagination",
}: {
  page: number;
  pageCount: number;
  onPageChange: (page: number) => void;
  label?: string;
}) {
  // Caller controls page state. Empty collections display page 1 of 1.
  const total = Math.max(1, Number.isFinite(pageCount) ? Math.trunc(pageCount) : 1);
  const current = Math.min(total, Math.max(1, Number.isFinite(page) ? Math.trunc(page) : 1));
  return (
    <nav aria-label={label} className="flex flex-wrap items-center justify-between gap-2">
      <Button variant="outline" disabled={current <= 1} onClick={() => onPageChange(current - 1)}>
        Previous
      </Button>
      <span role="status" className="text-sm text-muted-foreground">
        Page {current} of {total}
      </span>
      <Button
        variant="outline"
        disabled={current >= total}
        onClick={() => onPageChange(current + 1)}
      >
        Next
      </Button>
    </nav>
  );
}
