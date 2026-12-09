import { AdminRangeFilter } from "@/components/admin/AdminRangeFilter";
import { BarList, MetricCard, Unavailable, formatNumber } from "@/components/admin/Primitives";
import { TrendChart } from "@/components/admin/TrendChart";
import { pruneAnalyticsAction } from "@/lib/actions/admin";
import { resolveAdminRange } from "@/lib/admin/range";
import { requireAdmin } from "@/lib/auth/session";
import { getAdminAnalytics, getAdminSeries } from "@/lib/services/admin-metrics";
import { firstParam, type SearchParamsRecord } from "@/lib/utils/searchParams";

export const dynamic = "force-dynamic";

export default async function AdminAnalyticsPage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  await requireAdmin();
  const params = await searchParams;
  const range = resolveAdminRange({
    range: firstParam(params.range),
    from: firstParam(params.from),
    to: firstParam(params.to),
  });

  const [analytics, series] = await Promise.all([getAdminAnalytics(range), getAdminSeries(range)]);
  const busiest = analytics?.pages[0] ?? null;

  return (
    <>
      <div className="admin-head">
        <div>
          <h1>Visitor analytics</h1>
          <p>
            {range.label}
            {range.key === "custom" ? ` · ${range.fromDate} to ${range.toDate}` : ""} · first-party counts, no third
            party tracker.
          </p>
        </div>
        <AdminRangeFilter activeKey={range.key} from={range.fromDate} to={range.toDate} />
      </div>

      {analytics === null ? (
        <Unavailable title="Visitor analytics are unavailable" />
      ) : (
        <>
          <div className="kpi-grid">
            <MetricCard label="Page views" value={formatNumber(analytics.views)} hint="in this period" />
            <MetricCard
              label="Unique visitors"
              value={formatNumber(analytics.visitors)}
              hint="per-day hashes; a person is not followed across days"
            />
            <MetricCard label="Pages tracked" value={formatNumber(analytics.pages.length)} hint="paths with at least one view" />
            <MetricCard
              label="Busiest page"
              value={busiest ? formatNumber(busiest.views) : "—"}
              hint={busiest ? busiest.path : "No views recorded yet"}
              unavailable={!busiest}
            />
          </div>

          <section className="admin-card">
            <header>
              <h2>Traffic</h2>
              <small>Views and unique visitors per day</small>
            </header>
            {series === null ? (
              <p className="admin-note">The daily series could not be read.</p>
            ) : (
              <TrendChart
                labels={series.map((row) => row.day)}
                series={[
                  { label: "Views", color: "#12b5a6", values: series.map((row) => row.views) },
                  { label: "Unique visitors", color: "#8b5cf6", values: series.map((row) => row.visitors) },
                ]}
                emptyNote="No views in this period. Collection begins with the first visit after deployment."
              />
            )}
          </section>

          <div className="admin-split">
            <section className="admin-card">
              <header>
                <h2>Most visited pages</h2>
                <small>Top {Math.min(analytics.pages.length, 12)}</small>
              </header>
              {analytics.pages.length === 0 ? (
                <p className="admin-note">No page has been viewed in this period.</p>
              ) : (
                <div className="table-wrap">
                  <table className="tbl">
                    <thead>
                      <tr>
                        <th>Path</th>
                        <th>Views</th>
                        <th>Visitors</th>
                      </tr>
                    </thead>
                    <tbody>
                      {analytics.pages.map((page) => (
                        <tr key={page.path}>
                          <td className="tbl-title">{page.path}</td>
                          <td className="admin-count">{formatNumber(page.views)}</td>
                          <td className="admin-count">{formatNumber(page.visitors)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <div className="admin-grid">
              <section className="admin-card">
                <header>
                  <h2>Devices</h2>
                  <small>From the user agent, never stored</small>
                </header>
                <BarList
                  items={analytics.devices.map((row) => ({ label: row.device, value: row.views }))}
                  empty="No device data yet."
                />
              </section>

              <section className="admin-card">
                <header>
                  <h2>Referrers</h2>
                  <small>Host only</small>
                </header>
                <BarList
                  items={analytics.referrers.map((row) => ({ label: row.host, value: row.views }))}
                  empty="No referrer data yet."
                />
              </section>
            </div>
          </div>
        </>
      )}

      <section className="admin-card">
        <header>
          <h2>Collection and retention</h2>
          <small>First-party, aggregate by design</small>
        </header>
        <div className="detail-list">
          <div>
            <dt>Stored</dt>
            <dd>Day, path, device class, referrer host and a daily visitor hash.</dd>
          </div>
          <div>
            <dt>Not stored</dt>
            <dd>IP address, user agent, user id, email or full referrer URL.</dd>
          </div>
          <div>
            <dt>Deduplication</dt>
            <dd>One row per visitor, path and day, so a reload never inflates a count.</dd>
          </div>
          <div>
            <dt>Retention</dt>
            <dd>Rows older than 120 days can be removed with the button below or by a scheduled job.</dd>
          </div>
          <div>
            <dt>Honouring opt-out</dt>
            <dd>Browsers that send Do Not Track are not counted.</dd>
          </div>
        </div>
        <form action={pruneAnalyticsAction} style={{ marginTop: 12 }}>
          <button className="admin-btn" type="submit">
            Prune views older than 120 days
          </button>
        </form>
      </section>
    </>
  );
}
