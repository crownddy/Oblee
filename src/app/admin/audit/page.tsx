import { Pagination } from "@/components/admin/Pagination";
import { Unavailable, formatNumber } from "@/components/admin/Primitives";
import { requireAdmin } from "@/lib/auth/session";
import { getAdminAudit } from "@/lib/services/admin-system";
import { formatEventDate } from "@/lib/utils/format";
import { firstParam, type SearchParamsRecord } from "@/lib/utils/searchParams";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 50;

const ACTIONS = [
  { value: "", label: "Every action" },
  { value: "user.role", label: "Role change" },
  { value: "user.suspend", label: "Account suspended" },
  { value: "user.restore", label: "Account restored" },
  { value: "event.remove", label: "Event removed" },
  { value: "event.restore", label: "Event restored" },
  { value: "event.feature", label: "Event featured" },
  { value: "event.unfeature", label: "Event unfeatured" },
  { value: "report.status", label: "Report status" },
  { value: "notification.broadcast", label: "Announcement" },
  { value: "analytics.prune", label: "Analytics pruned" },
];

export default async function AdminAuditPage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  await requireAdmin();
  const params = await searchParams;
  const action = ACTIONS.some((item) => item.value === firstParam(params.action)) ? (firstParam(params.action) as string) : "";
  const page = Math.max(Number(firstParam(params.page) ?? 1) || 1, 1);

  const audit = await getAdminAudit({ limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE, action });
  const pageCount = audit ? Math.max(Math.ceil(audit.total / PAGE_SIZE), 1) : 1;

  return (
    <>
      <div className="admin-head">
        <div>
          <h1>Audit log</h1>
          <p>{audit ? `${formatNumber(audit.total)} recorded administrator actions.` : "The audit log is unavailable."}</p>
        </div>
      </div>

      <form className="filters" method="get" action="/admin/audit">
        <label>
          Action
          <select name="action" defaultValue={action}>
            {ACTIONS.map((item) => (
              <option key={item.value || "all"} value={item.value}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <div className="filters-actions">
          <button type="submit">Apply</button>
        </div>
      </form>

      {audit === null ? (
        <Unavailable title="The audit log is unavailable" />
      ) : audit.rows.length === 0 ? (
        <div className="admin-card">
          <p className="admin-note">No administrator action matches this filter.</p>
        </div>
      ) : (
        <>
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Action</th>
                  <th>Administrator</th>
                  <th>Target</th>
                  <th>Detail</th>
                  <th>Result</th>
                  <th>When</th>
                </tr>
              </thead>
              <tbody>
                {audit.rows.map((entry) => (
                  <tr key={entry.id}>
                    <td className="tbl-title">{entry.action}</td>
                    <td>{entry.actorEmail ?? "System"}</td>
                    <td>
                      {entry.targetType}
                      {entry.targetId ? <span className="tbl-sub">{entry.targetId}</span> : null}
                    </td>
                    <td>{Object.keys(entry.detail).length > 0 ? JSON.stringify(entry.detail) : "—"}</td>
                    <td>
                      <span className={`pill ${entry.result === "ok" ? "ok" : entry.result === "refused" ? "warn" : "danger"}`}>
                        {entry.result}
                      </span>
                    </td>
                    <td>{formatEventDate(entry.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <Pagination
            page={page}
            pageCount={pageCount}
            total={audit.total}
            pageSize={PAGE_SIZE}
            basePath="/admin/audit"
            params={{ action }}
          />
        </>
      )}

      <p className="admin-note">
        Rows are written by the database functions themselves, so a failed or refused action cannot disappear. The log is
        readable only with an administrator session and cannot be edited or deleted from the application.
      </p>
    </>
  );
}
