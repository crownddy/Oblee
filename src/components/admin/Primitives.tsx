import type { ReactNode } from "react";
import type { HealthCheck, HealthStatus } from "@/lib/types/admin";

export function formatNumber(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return new Intl.NumberFormat("en-NG").format(value);
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined) return "—";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`;
}

export function MetricCard({
  label,
  value,
  hint,
  tone = "default",
  unavailable,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: "default" | "ok" | "warn" | "danger";
  unavailable?: boolean;
}) {
  return (
    <div className={`kpi${unavailable ? " is-empty" : ""}${tone !== "default" ? ` tone-${tone}` : ""}`}>
      <span className="kpi-label">{label}</span>
      <b>{unavailable ? "—" : value}</b>
      {hint ? <span className="kpi-hint">{hint}</span> : null}
    </div>
  );
}

export function BarList({
  items,
  empty = "Nothing to show yet.",
  limit = 8,
}: {
  items: Array<{ label: string; value: number; color?: string }>;
  empty?: string;
  limit?: number;
}) {
  const shown = items.filter((item) => item.value > 0).slice(0, limit);
  if (shown.length === 0) return <p className="admin-note">{empty}</p>;
  const max = Math.max(...shown.map((item) => item.value), 1);

  return (
    <div className="barlist">
      {shown.map((item) => (
        <div className="barlist-row" key={item.label}>
          <span className="barlist-label" title={item.label}>
            {item.label}
          </span>
          <span className="barlist-value">{formatNumber(item.value)}</span>
          <span className="barlist-track">
            <span
              className="barlist-fill"
              style={{
                width: `${Math.max((item.value / max) * 100, 3)}%`,
                background: item.color ? `linear-gradient(90deg, ${item.color}, ${item.color})` : undefined,
              }}
            />
          </span>
        </div>
      ))}
    </div>
  );
}

export function Unavailable({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="unavailable">
      <b>{title}</b>
      {children ?? (
        <p>
          This section reads the administrative functions added in migration
          <code> 0024_admin_dashboard.sql</code>. Apply the migration to the project database, then reload this page.
        </p>
      )}
    </div>
  );
}

const HEALTH_LABEL: Record<HealthStatus, string> = {
  verified: "Verified",
  degraded: "Degraded",
  unavailable: "Unavailable",
  unverified: "Unverified",
};

export function HealthPill({ status }: { status: HealthStatus }) {
  const tone = status === "verified" ? "ok" : status === "degraded" ? "warn" : status === "unavailable" ? "danger" : "muted";
  return <span className={`pill ${tone}`}>{HEALTH_LABEL[status]}</span>;
}

export function HealthList({ checks }: { checks: HealthCheck[] }) {
  return (
    <div className="health-list">
      {checks.map((check) => (
        <div className="health-row" key={check.id}>
          <span className={`health-dot ${check.status}`} aria-hidden="true" />
          <div>
            <b>
              {check.label} <HealthPill status={check.status} />
            </b>
            <small>{check.detail}</small>
          </div>
        </div>
      ))}
    </div>
  );
}

export function statusTone(status: string): string {
  switch (status) {
    case "published":
      return "ok";
    case "archived":
      return "warn";
    case "cancelled":
      return "warn";
    case "removed":
      return "danger";
    case "open":
      return "danger";
    case "reviewing":
      return "warn";
    case "resolved":
      return "ok";
    case "dismissed":
      return "muted";
    default:
      return "muted";
  }
}

export function StatusPill({ status }: { status: string }) {
  return <span className={`pill ${statusTone(status)}`}>{status.replace(/_/g, " ")}</span>;
}
