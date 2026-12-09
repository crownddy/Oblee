import Link from "next/link";
import { notFound } from "next/navigation";
import { EventModeration } from "@/components/admin/AdminActionControls";
import { ReportActions } from "@/components/admin/AdminControls";
import { MetricCard, StatusPill, Unavailable, formatNumber } from "@/components/admin/Primitives";
import { requireAdmin } from "@/lib/auth/session";
import { categoryLabel } from "@/lib/constants";
import { adminEventDetail } from "@/lib/services/admin";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { formatEventDate, money } from "@/lib/utils/format";

export const dynamic = "force-dynamic";

export default async function AdminEventDetailPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const event = await adminEventDetail(id);

  if (!event) {
    if (!isSupabaseConfigured) {
      return (
        <>
          <div className="admin-head">
            <div>
              <h1>Event</h1>
              <p>Preview mode has no events.</p>
            </div>
            <Link className="admin-btn" href="/admin/events">
              Back to events
            </Link>
          </div>
          <Unavailable title="Event records need Supabase" />
        </>
      );
    }
    notFound();
  }

  return (
    <>
      <div className="admin-head">
        <div>
          <h1>{event.title}</h1>
          <p>
            {categoryLabel(event.category)} · {event.venue}
            {event.city ? `, ${event.city}` : ""} · {formatEventDate(event.startsAt, event.timezone)}
          </p>
        </div>
        <div className="admin-actions">
          <Link className="admin-btn" href={`/events/${event.id}`}>
            Public page
          </Link>
          <Link className="admin-btn" href="/admin/events">
            Back
          </Link>
        </div>
      </div>

      <div className="admin-actions">
        <StatusPill status={event.status} />
        <span className={`pill ${event.visibility === "private" ? "warn" : "muted"}`}>{event.visibility}</span>
        {event.isFeatured ? <span className="pill ok">featured</span> : null}
        <span className="pill muted">{event.isFree ? "free entry" : "paid entry"}</span>
      </div>

      <section className="admin-card">
        <header>
          <h2>Moderation</h2>
          <small>Every action is recorded in the audit log</small>
        </header>
        <EventModeration eventId={event.id} status={event.status} isFeatured={event.isFeatured} />
      </section>

      <div className="kpi-grid">
        <MetricCard label="Saved by" value={formatNumber(event.saveCount)} hint="members with this event saved" />
        <MetricCard label="Notifications" value={formatNumber(event.notificationCount)} hint="created for this event" />
        <MetricCard label="Reports" value={formatNumber(event.reports.length)} hint={`${formatNumber(event.openReports)} still open`} />
        <MetricCard label="Ticket tiers" value={formatNumber(event.tiers.length)} hint={event.isFree ? "free entry" : "paid entry"} />
      </div>

      <div className="admin-grid two">
        <section className="admin-card">
          <header>
            <h2>Listing</h2>
            <small>Stored facts</small>
          </header>
          <div className="detail-list">
            <div>
              <dt>Organiser</dt>
              <dd>
                <Link className="link" href={`/admin/users/${event.organiserId}`}>
                  {event.organiserName}
                </Link>
                <br />
                {event.organiserEmail}
              </dd>
            </div>
            <div>
              <dt>Event id</dt>
              <dd>{event.id}</dd>
            </div>
            <div>
              <dt>Created</dt>
              <dd>{formatEventDate(event.createdAt)}</dd>
            </div>
            <div>
              <dt>Published</dt>
              <dd>{event.publishedAt ? formatEventDate(event.publishedAt) : "Not published"}</dd>
            </div>
            <div>
              <dt>Archived</dt>
              <dd>{event.archivedAt ? formatEventDate(event.archivedAt) : "No"}</dd>
            </div>
            <div>
              <dt>Cancelled</dt>
              <dd>{event.cancelledAt ? formatEventDate(event.cancelledAt) : "No"}</dd>
            </div>
            <div>
              <dt>Timezone</dt>
              <dd>{event.timezone}</dd>
            </div>
            <div>
              <dt>Tags</dt>
              <dd>{event.tags.length > 0 ? event.tags.join(", ") : "None"}</dd>
            </div>
          </div>
        </section>

        <section className="admin-card">
          <header>
            <h2>Pricing</h2>
            <small>{event.isFree ? "Free entry" : "Paid entry"}</small>
          </header>
          {event.tiers.length === 0 ? (
            <p className="admin-note">
              {event.isFree ? "No ticket tiers are set for this free event." : "This event is marked paid but has no tiers yet."}
            </p>
          ) : (
            <div className="detail-list">
              {event.tiers.map((tier) => (
                <div key={tier.name}>
                  <dt>{tier.name}</dt>
                  <dd>{money(Number(tier.price))}</dd>
                </div>
              ))}
            </div>
          )}
          <p className="admin-note" style={{ marginTop: 12 }}>
            {event.description ? event.description : "No description was written."}
          </p>
        </section>
      </div>

      <section className="admin-card">
        <header>
          <h2>Reports on this event</h2>
          <small>{formatNumber(event.reports.length)} total</small>
        </header>
        {event.reports.length === 0 ? (
          <p className="admin-note">No member has reported this event.</p>
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Reason</th>
                  <th>Details</th>
                  <th>Status</th>
                  <th>Reported</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {event.reports.map((report) => (
                  <tr key={report.id}>
                    <td className="tbl-title">{report.reason}</td>
                    <td>{report.details || "—"}</td>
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
  );
}
