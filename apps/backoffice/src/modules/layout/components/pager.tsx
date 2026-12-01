import { Link } from "@tanstack/react-router";

interface PagerProps {
  page: number;
  pages: number;
}

/**
 * Links to the previous and the next page of the current list. The page is the `page` search
 * parameter, and the other search parameters are kept. It renders nothing for a single page.
 */
export function Pager({ page, pages }: PagerProps) {
  if (pages <= 1) {
    return null;
  }

  return (
    <nav aria-label="Pages" className="flex items-center gap-4 text-sm">
      {page > 1 && (
        <Link to="." search={(previous) => ({ ...previous, page: page - 1 })} className="underline">
          Previous page
        </Link>
      )}
      <span className="text-ink-muted">
        Page {page} of {pages}
      </span>
      {page < pages && (
        <Link to="." search={(previous) => ({ ...previous, page: page + 1 })} className="underline">
          Next page
        </Link>
      )}
    </nav>
  );
}
