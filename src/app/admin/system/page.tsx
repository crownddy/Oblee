import { BarList, HealthList, MetricCard, formatBytes, formatNumber } from "@/components/admin/Primitives";
import { requireAdmin } from "@/lib/auth/session";
import { getAdminHealth, getAdminStorage } from "@/lib/services/admin-system";
import { formatEventDate } from "@/lib/utils/format";

export const dynamic = "force-dynamic";

function quota(name: string): number | null {
  const raw = (process.env[name] ?? "").trim();
  if (!raw) return null;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : null;
}

export default async function AdminSystemPage() {
  await requireAdmin();
  const [health, storage] = await Promise.all([getAdminHealth(), getAdminStorage()]);

  const dbQuota = quota("SUPABASE_DB_QUOTA_BYTES");
  const storageQuota = quota("SUPABASE_STORAGE_QUOTA_BYTES");

  return (
    <>
      <div className="admin-head">
        <div>
          <h1>System health</h1>
          <p>Checked {formatEventDate(health.checkedAt)}. A check that cannot be read is never reported as healthy.</p>
        </div>
      </div>

      <section className="admin-card">
        <header>
          <h2>Services</h2>
          <small>{formatNumber(health.checks.length)} checks</small>
        </header>
        <HealthList checks={health.checks} />
      </section>

      {storage === null ? (
        <section className="admin-card">
          <p className="admin-note">Database and storage usage could not be read.</p>
        </section>
      ) : (
        <>
          <div className="kpi-grid">
            <MetricCard
              label="Database size"
              value={formatBytes(storage.database.sizeBytes)}
              hint={dbQuota ? `of ${formatBytes(dbQuota)} plan quota` : "Plan quota is not configured"}
            />
            <MetricCard
              label="Storage used"
              value={storage.storage ? formatBytes(storage.storage.bytes) : "—"}
              hint={
                storage.storage
                  ? `${formatNumber(storage.storage.objects)} objects${storageQuota ? ` · of ${formatBytes(storageQuota)}` : ""}`
                  : storage.storageError ?? "Storage metrics are not readable"
              }
              unavailable={!storage.storage}
            />
            <MetricCard label="Largest table" value={storage.database.tables[0]?.table ?? "—"} hint={storage.database.tables[0] ? formatBytes(storage.database.tables[0].bytes) : "No tables"} />
            <MetricCard label="Checked" value={formatEventDate(storage.checkedAt)} hint="read directly from Postgres" />
          </div>

          <div className="admin-grid two">
            <section className="admin-card">
              <header>
                <h2>Table sizes</h2>
                <small>Total including indexes</small>
              </header>
              <BarList
                items={storage.database.tables.map((table) => ({ label: table.table, value: table.bytes }))}
                empty="No public tables found."
              />
            </section>

            <section className="admin-card">
              <header>
                <h2>Quotas</h2>
                <small>Optional, from environment variables</small>
              </header>
              <div className="detail-list">
                <div>
                  <dt>Database quota</dt>
                  <dd>{dbQuota ? formatBytes(dbQuota) : "Not configured (set SUPABASE_DB_QUOTA_BYTES)"}</dd>
                </div>
                <div>
                  <dt>Storage quota</dt>
                  <dd>{storageQuota ? formatBytes(storageQuota) : "Not configured (set SUPABASE_STORAGE_QUOTA_BYTES)"}</dd>
                </div>
                <div>
                  <dt>Storage metadata</dt>
                  <dd>{storage.storage ? "Readable" : storage.storageError ?? "Not readable"}</dd>
                </div>
              </div>
              <p className="admin-note" style={{ marginTop: 10 }}>
                Supabase plan limits live in the Supabase dashboard, not in the database. Add the two variables above if
                you want the percentage of plan quota shown here; without them the raw usage is still exact.
              </p>
            </section>
          </div>
        </>
      )}

      <p className="admin-note">
        Uptime is not stored by Oblee. The hosting provider reports request-level uptime; this page only verifies that
        each dependency answers right now.
      </p>
    </>
  );
}
