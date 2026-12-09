import Link from "next/link";
import { Pagination } from "@/components/admin/Pagination";
import { StatusPill, Unavailable, formatNumber } from "@/components/admin/Primitives";
import { requireAdmin } from "@/lib/auth/session";
import { CATEGORIES, categoryLabel } from "@/lib/constants";
import { adminListEvents } from "@/lib/services/admin";
import { formatEventDate } from "@/lib/utils/format";
import { firstParam, type SearchParamsRecord } from "@/lib/utils/searchParams";
import type { EventStatus } from "@/lib/constants";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 25;

const STATUSES: Array<{ value: string; label: string }> = [
  { value: "", label: "Any status" },
  { value: "published", label: "Published" },
  { value: "archived", label: "Archived" },
  { value: "cancelled", label: "Cancelled" },
  { value: "removed", label: "Removed" },
];

const FREE_OPTIONS = [
  { value: "", label: "Free and paid" },
  { value: "free", label: "Free entry" },
  { value: "paid", label: "Paid entry" },
];

export default async function AdminEventsPage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  await requireAdmin();
  const params = await searchParams;

  const search = firstParam(params.q) ?? "";
  const statusParam = firstParam(params.status) ?? "";
  const status = STATUSES.some((item) => item.value === statusParam) && statusParam ? (statusParam as EventStatus) : null;
  const categoryParam = firstParam(params.category) ?? "";
  const category = CATEGORIES.some((item) => item.value === categoryParam) ? categoryParam : null;
  const city = firstParam(params.city) ?? "";
  const freeParam = firstParam(params.free) ?? "";
  const free = freeParam === "free" ? true : freeParam === "paid" ? false : null;
  const from = firstParam(params.from) ?? "";
  const to = firstParam(params.to) ?? "";
  const page = Math.max(Number(firstParam(params.page) ?? 1) || 1, 1);

  const result = await adminListEvents({
    search,
    status,
    category,
    city,
    free,
    from: /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : null,
    to: /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : null,
    page,
    pageSize: PAGE_SIZE,
  });

  const pageCount = result ? Math.max(Math.ceil(result.total / PAGE_SIZE), 1) : 1;

  return (
    <>
      <div className="admin-head">
        <div>
          <h1>Events</h1>
          <p>{result ? `${formatNumber(result.total)} events match this view.` : "The event directory is unavailable."}</p>
        </div>
        <Link className="admin-btn" href="/admin/reports">
          Reports
        </Link>
      </div>

      <form className="filters" method="get" action="/admin/events">
        <label>
          Search
          <input name="q" defaultValue={search} placeholder="Title or organiser" />
        </label>
        <label>
          Status
          <select name="status" defaultValue={statusParam}>
            {STATUSES.map((item) => (
              <option key={item.value || "any"} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Category
          <select name="category" defaultValue={categoryParam}>
            <option value="">Any category</option>
            {CATEGORIES.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          City
          <input name="city" defaultValue={city} placeholder="Lagos" />
        </label>
        <label>
          Pricing
          <select name="free" defaultValue={freeParam}>
            {FREE_OPTIONS.map((item) => (
              <option key={item.value || "any"} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Starts from
          <input type="date" name="from" defaultValue={from} />
        </label>
        <label>
          Starts before
          <input type="date" name="to" defaultValue={to} />
        </label>
        <div className="filters-actions">
          <button type="submit">Apply</button>
          <Link className="admin-btn" href="/admin/events">
            Reset
          </Link>
        </div>
      </form>

      {result === null ? (
        <Unavailable title="The event directory is unavailable" />
      ) : result.rows.length === 0 ? (
        <div className="admin-card">
          <p className="admin-note">No events match these filters.</p>
        </div>
      ) : (
        <>
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Event</th>
                  <th>Organiser</th>
                  <th>Starts</th>
                  <th>Status</th>
                  <th>Saves</th>
                  <th>Open reports</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {result.rows.map((event) => (
                  <tr key={event.id}>
                    <td>
                      <Link href={`/admin/events/${event.id}`} className="tbl-title">
                        {event.title}
                      </Link>
                      <span className="tbl-sub">
                        {categoryLabel(event.category)} · {event.city || event.venue}
                        {event.isFeatured ? " · featured" : ""}
                      </span>
                    </td>
                    <td>{event.organiserName}</td>
                    <td>{formatEventDate(event.startsAt)}</td>
                    <td>
                      <StatusPill status={event.status} />
                    </td>
                    <td className="admin-count">{formatNumber(event.saveCount)}</td>
                    <td className="admin-count">
                      {event.openReports > 0 ? (
                        <span className="pill danger">{formatNumber(event.openReports)}</span>
                      ) : (
                        formatNumber(0)
                      )}
                    </td>
                    <td>
                      <Link className="admin-btn" href={`/admin/events/${event.id}`}>
                        Review
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <Pagination
            page={page}
            pageCount={pageCount}
            total={result.total}
            pageSize={PAGE_SIZE}
            basePath="/admin/events"
            params={{ q: search, status: statusParam, category: categoryParam, city, free: freeParam, from, to }}
          />
        </>
      )}

      <p className="admin-note">
        Archiving, cancelling, restoring and removing all run through the database functions. A removed event keeps its
        row so its reports stay investigable; restoring returns it to <code>published</code>.
      </p>
    </>
  );
}
