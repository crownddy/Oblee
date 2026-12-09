import Link from "next/link";

export function Pagination({
  page,
  pageCount,
  total,
  pageSize,
  basePath,
  params,
}: {
  page: number;
  pageCount: number;
  total: number;
  pageSize: number;
  basePath: string;
  params: Record<string, string | undefined>;
}) {
  const href = (target: number) => {
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if (value) search.set(key, value);
    }
    if (target > 1) search.set("page", String(target));
    const query = search.toString();
    return query ? `${basePath}?${query}` : basePath;
  };

  const first = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, total);

  return (
    <div className="pager">
      <span className="admin-note">
        {total === 0 ? "No results" : `${first}–${last} of ${total}`}
      </span>
      <div className="pager-links">
        {page > 1 ? <Link href={href(page - 1)}>Previous</Link> : <span aria-disabled="true">Previous</span>}
        <span aria-current="page">
          {page} / {Math.max(pageCount, 1)}
        </span>
        {page < pageCount ? <Link href={href(page + 1)}>Next</Link> : <span aria-disabled="true">Next</span>}
      </div>
    </div>
  );
}
