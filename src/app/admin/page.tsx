import Link from "next/link";
import { AdminRangeFilter } from "@/components/admin/AdminRangeFilter";
import { BarList, MetricCard, Unavailable, formatNumber } from "@/components/admin/Primitives";
import { TrendChart } from "@/components/admin/TrendChart";
import { resolveAdminRange } from "@/lib/admin/range";
import { requireAdmin } from "@/lib/auth/session";
import { categoryLabel } from "@/lib/constants";
import { getAdminBreakdowns, getAdminOverview, getAdminSeries } from "@/lib/services/admin-metrics";
import { firstParam, type SearchParamsRecord } from "@/lib/utils/searchParams";

export const dynamic = "force-dynamic";

export default async function AdminOverviewPage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  await requireAdmin();
  const params = await searchParams;
  const range = resolveAdminRange({
    range: firstParam(params.range),
    from: firstParam(params.from),
    to: firstParam(params.to),
  });

  const [overview, series, breakdowns] = await Promise.all([
    getAdminOverview(range),
    getAdminSeries(range),
    getAdminBreakdowns(),
  ]);

  const labels = (series ?? []).map((row) => row.day);

  return (
    <>
      <div className="admin-head">
        <div>
          <h1>Platform overview</h1>
          <p>
            {range.label}
            {range.key === "custom" ? ` · ${range.fromDate} to ${range.toDate}` : ""} · figures are read live from
            Postgres.
          </p>
        </div>
        <AdminRangeFilter activeKey={range.key} from={range.fromDate} to={range.toDate} />
      </div>

      {range.adjusted ? (
        <p className="admin-note">
          The requested range was adjusted to the last {range.key === "custom" ? "366 days" : "30 days"} ending today.
        </p>
      ) : null}

      {overview === null ? (
        <Unavailable title="Overview metrics are unavailable" />
      ) : (
        <>
          <div className="kpi-grid">
            <MetricCard
              label="Registered users"
              value={formatNumber(overview.users.total)}
              hint={`+${formatNumber(overview.users.inRange)} in this period · ${formatNumber(overview.users.admins)} admins`}
            />
            <MetricCard
              label="New sign-ups"
              value={formatNumber(overview.users.inRange)}
              hint={`${formatNumber(overview.users.today)} today · ${formatNumber(overview.users.week)} this week`}
            />
            <MetricCard
              label="Published events"
              value={formatNumber(overview.events.published)}
              hint={`${formatNumber(overview.events.total)} total · ${formatNumber(overview.events.featured)} featured`}
            />
            <MetricCard
              label="Closed events"
              value={formatNumber(overview.events.archived + overview.events.cancelled)}
              hint={`${formatNumber(overview.events.archived)} archived · ${formatNumber(overview.events.cancelled)} cancelled`}
            />
            <MetricCard
              label="Saved events"
              value={formatNumber(overview.saves.total)}
              hint={`+${formatNumber(overview.saves.inRange)} in this period`}
            />
            <MetricCard
              label="Open reports"
              value={formatNumber(overview.reports.open)}
              hint={`${formatNumber(overview.reports.reviewing)} in review · ${formatNumber(overview.reports.total)} all time`}
              tone={overview.reports.open > 0 ? "warn" : "ok"}
            />
            <MetricCard
              label="Notifications"
              value={formatNumber(overview.notifications.total)}
              hint={`${formatNumber(overview.notifications.pushSent)} pushed · ${formatNumber(overview.notifications.pushFailed)} failed`}
              tone={overview.notifications.pushFailed > 0 ? "danger" : "default"}
            />
            <MetricCard
              label="Visits"
              value={formatNumber(overview.visits.views)}
              hint={`${formatNumber(overview.visits.visitors)} unique visitors · recorded since the collector was deployed`}
            />
          </div>

          <div className="admin-split">
            <section className="admin-card">
              <header>
                <h2>Growth</h2>
                <small>Accounts, events and saves per day</small>
              </header>
              {series === null ? (
                <p className="admin-note">The daily series could not be read.</p>
              ) : (
                <TrendChart
                  labels={labels}
                  series={[
                    { label: "Sign-ups", color: "#6a47f5", values: series.map((row) => row.users) },
                    { label: "Events", color: "#ff4fa3", values: series.map((row) => row.events) },
                    { label: "Saves", color: "#16b6ff", values: series.map((row) => row.saves) },
                  ]}
                />
              )}
            </section>

            <section className="admin-card">
              <header>
                <h2>Traffic</h2>
                <small>Page views and unique visitors per day</small>
              </header>
              {series === null ? (
                <p className="admin-note">The daily series could not be read.</p>
              ) : (
                <TrendChart
                  labels={labels}
                  series={[
                    { label: "Views", color: "#12b5a6", values: series.map((row) => row.views) },
                    { label: "Unique visitors", color: "#8b5cf6", values: series.map((row) => row.visitors) },
                  ]}
                  emptyNote="No page views recorded yet. Collection starts with the first visit after deployment."
                />
              )}
            </section>
          </div>

          <div className="admin-grid two">
            <section className="admin-card">
              <header>
                <h2>Events by category</h2>
                <small>{formatNumber(overview.events.total)} events</small>
              </header>
              <BarList
                items={(breakdowns?.categories ?? []).map((row) => ({
                  label: categoryLabel(row.category),
                  value: row.count,
                }))}
                empty="No events have been created yet."
              />
            </section>

            <section className="admin-card">
              <header>
                <h2>Where events happen</h2>
                <small>Top cities</small>
              </header>
              <BarList
                items={(breakdowns?.cities ?? []).map((row) => ({ label: row.city, value: row.count }))}
                empty="No cities recorded yet."
              />
            </section>

            <section className="admin-card">
              <header>
                <h2>Free and paid</h2>
                <small>Across all events</small>
              </header>
              <BarList
                items={[
                  { label: "Free entry", value: overview.events.free },
                  { label: "Paid entry", value: overview.events.paid },
                ]}
                empty="No events yet."
              />
              <p className="admin-note" style={{ marginTop: 10 }}>
                Oblee has no draft state: an event is published as soon as its organiser saves it, so there is no draft
                count to show.
              </p>
            </section>

            <section className="admin-card">
              <header>
                <h2>Signed-in activity</h2>
                <small>Derived from saves, publishing and notifications read</small>
              </header>
              <BarList
                items={[
                  { label: "Daily active", value: overview.activity.dau },
                  { label: "Weekly active", value: overview.activity.wau },
                  { label: "Monthly active", value: overview.activity.mau },
                ]}
                empty="No signed-in activity recorded yet."
              />
              <p className="admin-note" style={{ marginTop: 10 }}>
                Page views are counted without user ids, so this figure never includes anonymous browsing.
              </p>
            </section>
          </div>

          <section className="admin-card">
            <header>
              <h2>Work queues</h2>
              <small>Jump straight to the action</small>
            </header>
            <div className="admin-actions">
              <Link className="admin-btn" href="/admin/reports">
                Reports ({formatNumber(overview.reports.open)} open)
              </Link>
              <Link className="admin-btn" href="/admin/users?status=suspended">
                Suspended accounts ({formatNumber(overview.users.suspended)})
              </Link>
              <Link className="admin-btn" href="/admin/events?status=cancelled">
                Cancelled events ({formatNumber(overview.events.cancelled)})
              </Link>
              <Link className="admin-btn" href="/admin/users?status=all&role=organiser">
                Organisers
              </Link>
              <Link className="admin-btn" href="/admin/audit">
                Audit log
              </Link>
            </div>
            <p className="admin-note" style={{ marginTop: 10 }}>
              {formatNumber(overview.users.unverified)} accounts still have no date of birth on file and cannot publish
              until they verify their age.
            </p>
          </section>
        </>
      )}
    </>
  );
}
