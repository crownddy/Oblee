import { BroadcastForm } from "@/components/admin/AdminActionControls";
import { BarList, MetricCard, Unavailable, formatNumber } from "@/components/admin/Primitives";
import {
  getAdminFailedNotifications,
  getAdminNotificationStats,
  getNotificationHealth,
} from "@/lib/services/admin-system";
import { requireAdmin } from "@/lib/auth/session";
import { formatEventDate } from "@/lib/utils/format";

export const dynamic = "force-dynamic";

const DELIVERY_LABEL: Record<string, string> = {
  ready: "Ready",
  migrations_missing: "Migrations missing",
  unconfigured: "Not configured",
  unknown: "Unknown",
};

const SCHEDULER_LABEL: Record<string, string> = {
  running: "Running",
  stalled: "Stalled",
  disabled: "Disabled",
  never_run: "Never run",
  failing: "Failing",
  not_scheduled: "Not scheduled",
  unknown: "Unknown",
};

function tone(value: string, good: string[]): string {
  if (good.includes(value)) return "ok";
  if (value === "unknown") return "muted";
  return "warn";
}

export default async function AdminNotificationsPage() {
  await requireAdmin();
  const [stats, failures, diagnostics] = await Promise.all([
    getAdminNotificationStats(),
    getAdminFailedNotifications(10),
    getNotificationHealth(),
  ]);

  return (
    <>
      <div className="admin-head">
        <div>
          <h1>Notifications</h1>
          <p>Delivery health, recent failures and platform announcements.</p>
        </div>
      </div>

      {stats === null ? (
        <Unavailable title="Notification statistics are unavailable" />
      ) : (
        <>
          <div className="kpi-grid">
            <MetricCard label="Notifications" value={formatNumber(stats.totals.total)} hint={`${formatNumber(stats.totals.unread)} unread`} />
            <MetricCard label="Pushed" value={formatNumber(stats.totals.pushSent)} hint={`${formatNumber(stats.totals.pushPending)} waiting`} tone="ok" />
            <MetricCard
              label="Failed pushes"
              value={formatNumber(stats.totals.pushFailed)}
              hint={`${formatNumber(stats.totals.subscriptionsWithError)} subscriptions with errors`}
              tone={stats.totals.pushFailed > 0 ? "danger" : "default"}
            />
            <MetricCard label="Push subscriptions" value={formatNumber(stats.totals.subscriptions)} hint="browsers subscribed" />
            <MetricCard label="Reminders pending" value={formatNumber(stats.reminders.pending)} hint={`${formatNumber(stats.reminders.overdue)} overdue`} />
            <MetricCard label="Reminders sent" value={formatNumber(stats.reminders.sent)} />
            <MetricCard
              label="Last push"
              value={stats.lastDeliveryAt ? formatEventDate(stats.lastDeliveryAt) : "—"}
              hint={stats.lastDeliveryAt ? "last successful delivery" : "no push has been delivered yet"}
              unavailable={!stats.lastDeliveryAt}
            />
            <MetricCard
              label="Last notification"
              value={stats.lastCreatedAt ? formatEventDate(stats.lastCreatedAt) : "—"}
              hint="newest row in the table"
              unavailable={!stats.lastCreatedAt}
            />
          </div>

          <div className="admin-grid two">
            <section className="admin-card">
              <header>
                <h2>By kind</h2>
                <small>All time</small>
              </header>
              <BarList
                items={stats.byKind.map((row) => ({ label: row.kind.replace(/_/g, " "), value: row.count }))}
                empty="No notification has been created yet."
              />
            </section>

            <section className="admin-card">
              <header>
                <h2>Delivery health</h2>
                <small>Read-only diagnostics</small>
              </header>
              <div className="detail-list">
                <div>
                  <dt>In-app</dt>
                  <dd>
                    <span className={`pill ${tone(diagnostics.verdict.inApp, ["ready"])}`}>
                      {DELIVERY_LABEL[diagnostics.verdict.inApp] ?? diagnostics.verdict.inApp}
                    </span>
                  </dd>
                </div>
                <div>
                  <dt>Push</dt>
                  <dd>
                    <span className={`pill ${tone(diagnostics.verdict.push, ["ready"])}`}>
                      {DELIVERY_LABEL[diagnostics.verdict.push] ?? diagnostics.verdict.push}
                    </span>
                  </dd>
                </div>
                <div>
                  <dt>Scheduler</dt>
                  <dd>
                    <span className={`pill ${tone(diagnostics.verdict.scheduler, ["running"])}`}>
                      {SCHEDULER_LABEL[diagnostics.verdict.scheduler] ?? diagnostics.verdict.scheduler}
                    </span>
                  </dd>
                </div>
                <div>
                  <dt>Dispatch secret</dt>
                  <dd>{diagnostics.config.dispatchSecret ? "Set" : "Not set"}</dd>
                </div>
                <div>
                  <dt>VAPID keys</dt>
                  <dd>
                    {diagnostics.config.push.publicKeyPresent && diagnostics.config.push.privateKeyPresent
                      ? "Both present"
                      : diagnostics.config.push.publicKeyPresent
                        ? "Public key only"
                        : diagnostics.config.push.privateKeyPresent
                          ? "Private key only"
                          : "Not set"}
                  </dd>
                </div>
              </div>
              {diagnostics.notes.length > 0 ? (
                <ul className="admin-note" style={{ marginTop: 10, paddingLeft: 16, listStyle: "disc" }}>
                  {diagnostics.notes.slice(0, 4).map((note) => (
                    <li key={note}>{note}</li>
                  ))}
                </ul>
              ) : null}
            </section>
          </div>

          <section className="admin-card">
            <header>
              <h2>Failed deliveries</h2>
              <small>{formatNumber(failures.length)} recent</small>
            </header>
            {failures.length === 0 ? (
              <p className="admin-note">No delivery has exhausted its retries.</p>
            ) : (
              <div className="table-wrap">
                <table className="tbl">
                  <thead>
                    <tr>
                      <th>Kind</th>
                      <th>Attempts</th>
                      <th>Error</th>
                      <th>Created</th>
                      <th>Account</th>
                    </tr>
                  </thead>
                  <tbody>
                    {failures.map((failure) => (
                      <tr key={failure.id}>
                        <td className="tbl-title">{failure.kind.replace(/_/g, " ")}</td>
                        <td className="admin-count">{formatNumber(failure.attempts)}</td>
                        <td>{failure.error ?? "No error recorded"}</td>
                        <td>{formatEventDate(failure.createdAt)}</td>
                        <td>{failure.userId.slice(0, 8)}…</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="admin-note" style={{ marginTop: 10 }}>
              A notification is leased once, retried up to five times and then left here. Push endpoints and keys are
              never displayed.
            </p>
          </section>
        </>
      )}

      <section className="admin-card">
        <header>
          <h2>Platform announcement</h2>
          <small>Writes to every active account</small>
        </header>
        <BroadcastForm />
      </section>
    </>
  );
}
