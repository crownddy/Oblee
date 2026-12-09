import Link from "next/link";
import { ReportActions } from "@/components/admin/AdminControls";
import { MetricCard, StatusPill, formatNumber } from "@/components/admin/Primitives";
import { requireAdmin } from "@/lib/auth/session";
import { adminListReports } from "@/lib/services/admin";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { formatEventDate } from "@/lib/utils/format";

export const dynamic = "force-dynamic";

export default async function AdminReportsPage() {
  await requireAdmin();
  const reports = await adminListReports();
  const counts = {
    open: reports.filter((report) => report.status === "open").length,
    reviewing: reports.filter((report) => report.status === "reviewing").length,
    resolved: reports.filter((report) => report.status === "resolved").length,
    dismissed: reports.filter((report) => report.status === "dismissed").length,
  };
  const queue = reports.filter((report) => report.status === "open" || report.status === "reviewing");
  const closed = reports.filter((report) => report.status !== "open" && report.status !== "reviewing");

  return (
    <>
      <div className="admin-head">
        <div>
          <h1>Reports</h1>
          <p>
            {isSupabaseConfigured
              ? `${formatNumber(queue.length)} of the ${formatNumber(reports.length)} most recent reports need attention.`
              : "Preview mode has no reports."}
          </p>
        </div>
        <Link className="admin-btn" href="/admin/events">
          Browse events
        </Link>
      </div>

      <div className="kpi-grid">
        <MetricCard label="Open" value={formatNumber(counts.open)} tone={counts.open > 0 ? "warn" : "ok"} />
        <MetricCard label="In review" value={formatNumber(counts.reviewing)} />
        <MetricCard label="Resolved" value={formatNumber(counts.resolved)} tone="ok" />
        <MetricCard label="Dismissed" value={formatNumber(counts.dismissed)} />
      </div>

      {!isSupabaseConfigured ? (
        <div className="admin-card">
          <p className="admin-note">Reports are read from Supabase, which is not configured in this environment.</p>
        </div>
      ) : reports.length === 0 ? (
        <div className="admin-card">
          <p className="admin-note">No reports have been sent.</p>
        </div>
      ) : (
        <>
          <section className="admin-card">
            <header>
              <h2>Needs attention</h2>
              <small>{formatNumber(queue.length)} open or in review</small>
            </header>
            {queue.length === 0 ? (
              <p className="admin-note">Nothing is waiting. Closed reports stay listed below.</p>
            ) : (
              <div className="table-wrap">
                <table className="tbl">
                  <thead>
                    <tr>
                      <th>Event</th>
                      <th>Reason</th>
                      <th>Reported by</th>
                      <th>Status</th>
                      <th>When</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {queue.map((report) => (
                      <tr key={report.id}>
                        <td>
                          <Link className="tbl-title" href={`/admin/events/${report.eventId}`}>
                            {report.eventTitle}
                          </Link>
                          <span className="tbl-sub">{report.details || "No details given"}</span>
                        </td>
                        <td>{report.reason}</td>
                        <td>{report.reporterName}</td>
                        <td>
                          <StatusPill status={report.status} />
                        </td>
                        <td>{formatEventDate(report.createdAt)}</td>
                        <td>
                          <ReportActions reportId={report.id} status={report.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="admin-card">
            <header>
              <h2>Closed</h2>
              <small>{formatNumber(closed.length)} resolved or dismissed</small>
            </header>
            {closed.length === 0 ? (
              <p className="admin-note">No report has been closed yet.</p>
            ) : (
              <div className="table-wrap">
                <table className="tbl">
                  <thead>
                    <tr>
                      <th>Event</th>
                      <th>Reason</th>
                      <th>Status</th>
                      <th>When</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {closed.map((report) => (
                      <tr key={report.id}>
                        <td>
                          <Link className="tbl-title" href={`/admin/events/${report.eventId}`}>
                            {report.eventTitle}
                          </Link>
                        </td>
                        <td>{report.reason}</td>
                        <td>
                          <StatusPill status={report.status} />
                        </td>
                        <td>{formatEventDate(report.createdAt)}</td>
                        <td>
                          <ReportActions reportId={report.id} status={report.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      <p className="admin-note">
        A member can hold one open report per event. Closing a report records the administrator and the time, and the
        change is written to the audit log.
      </p>
    </>
  );
}
