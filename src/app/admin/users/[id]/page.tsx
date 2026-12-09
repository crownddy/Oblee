import Link from "next/link";
import { notFound } from "next/navigation";
import { SuspendControl } from "@/components/admin/AdminActionControls";
import { UserRoleControl } from "@/components/admin/AdminControls";
import { MetricCard, StatusPill, Unavailable, formatNumber } from "@/components/admin/Primitives";
import { requireAdmin } from "@/lib/auth/session";
import { adminUserDetail } from "@/lib/services/admin";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { formatEventDate } from "@/lib/utils/format";

export const dynamic = "force-dynamic";

export default async function AdminUserDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const viewer = await requireAdmin();
  const { id } = await params;
  const user = await adminUserDetail(id);

  if (!user) {
    if (!isSupabaseConfigured) {
      return (
        <>
          <div className="admin-head">
            <div>
              <h1>Account</h1>
              <p>Preview mode has no accounts.</p>
            </div>
            <Link className="admin-btn" href="/admin/users">
              Back to users
            </Link>
          </div>
          <Unavailable title="Account records need Supabase" />
        </>
      );
    }
    notFound();
  }

  const isSelf = user.id === viewer.id;

  return (
    <>
      <div className="admin-head">
        <div>
          <h1>{user.fullName || "Oblee member"}</h1>
          <p>{user.email}</p>
        </div>
        <Link className="admin-btn" href="/admin/users">
          Back to users
        </Link>
      </div>

      <div className="admin-actions">
        <span className="pill">{user.role}</span>
        {user.isMaster ? <span className="pill ok">master administrator</span> : null}
        {user.suspendedAt ? <span className="pill danger">suspended</span> : <span className="pill ok">active</span>}
        {user.ageVerified ? <span className="pill ok">age verified</span> : <span className="pill warn">no date of birth</span>}
      </div>

      <div className="admin-grid two">
        <section className="admin-card">
          <header>
            <h2>Account</h2>
            <small>Read-only facts</small>
          </header>
          <div className="detail-list">
            <div>
              <dt>Account id</dt>
              <dd>{user.id}</dd>
            </div>
            <div>
              <dt>Joined</dt>
              <dd>{formatEventDate(user.createdAt)}</dd>
            </div>
            <div>
              <dt>Last sign-in</dt>
              <dd>{user.lastSignInAt ? formatEventDate(user.lastSignInAt) : "Never recorded"}</dd>
            </div>
            <div>
              <dt>Email confirmed</dt>
              <dd>{user.emailConfirmedAt ? formatEventDate(user.emailConfirmedAt) : "Not confirmed"}</dd>
            </div>
            <div>
              <dt>Suspended</dt>
              <dd>{user.suspendedAt ? `${formatEventDate(user.suspendedAt)} — ${user.suspendedReason ?? "no reason given"}` : "No"}</dd>
            </div>
          </div>
        </section>

        <section className="admin-card">
          <header>
            <h2>Access</h2>
            <small>Role and suspension</small>
          </header>
          {user.isMaster ? (
            <p className="admin-note">
              The master administrator is identified by the verified email on the auth account. The database refuses to
              change this role, suspend the account or delete the profile.
            </p>
          ) : (
            <div className="admin-actions" style={{ marginBottom: 12 }}>
              <UserRoleControl userId={user.id} role={user.role} isSelf={isSelf} />
            </div>
          )}
          <SuspendControl
            userId={user.id}
            suspended={Boolean(user.suspendedAt)}
            disabled={isSelf || user.isMaster}
            disabledReason={
              isSelf ? "You cannot suspend your own account." : "The master administrator cannot be suspended."
            }
          />
        </section>
      </div>

      <div className="kpi-grid">
        <MetricCard label="Events created" value={formatNumber(user.eventCount)} />
        <MetricCard label="Events saved" value={formatNumber(user.savedCount)} />
        <MetricCard label="Reports filed" value={formatNumber(user.reportCount)} />
        <MetricCard label="Notifications" value={formatNumber(user.notifications)} hint={`${formatNumber(user.unread)} unread`} />
      </div>

      <section className="admin-card">
        <header>
          <h2>Events by this account</h2>
          <small>{formatNumber(user.events.length)} shown</small>
        </header>
        {user.events.length === 0 ? (
          <p className="admin-note">This account has not created an event.</p>
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Event</th>
                  <th>Status</th>
                  <th>Starts</th>
                  <th>Created</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {user.events.map((event) => (
                  <tr key={event.id}>
                    <td className="tbl-title">{event.title}</td>
                    <td>
                      <StatusPill status={event.status} />
                    </td>
                    <td>{formatEventDate(event.startsAt)}</td>
                    <td>{formatEventDate(event.createdAt)}</td>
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
        )}
      </section>

      <section className="admin-card">
        <header>
          <h2>Administrator actions on this account</h2>
          <small>{formatNumber(user.recentAudit.length)} entries</small>
        </header>
        {user.recentAudit.length === 0 ? (
          <p className="admin-note">No administrator action has been recorded for this account.</p>
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Action</th>
                  <th>By</th>
                  <th>Result</th>
                  <th>When</th>
                </tr>
              </thead>
              <tbody>
                {user.recentAudit.map((entry) => (
                  <tr key={entry.id}>
                    <td className="tbl-title">{entry.action}</td>
                    <td>{entry.actorEmail ?? "System"}</td>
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
        )}
      </section>
    </>
  );
}
