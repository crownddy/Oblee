import Link from "next/link";
import { UserRoleControl } from "@/components/admin/AdminControls";
import { Pagination } from "@/components/admin/Pagination";
import { Unavailable, formatNumber } from "@/components/admin/Primitives";
import { requireAdmin } from "@/lib/auth/session";
import { adminListUsers } from "@/lib/services/admin";
import { formatEventDate } from "@/lib/utils/format";
import { firstParam, type SearchParamsRecord } from "@/lib/utils/searchParams";
import type { UserRole } from "@/lib/types/domain";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 25;

const STATUS_OPTIONS = [
  { value: "all", label: "All accounts" },
  { value: "active", label: "Active" },
  { value: "suspended", label: "Suspended" },
  { value: "admin", label: "Administrators" },
  { value: "organiser", label: "Organisers" },
  { value: "attendee", label: "Attendees" },
];

export default async function AdminUsersPage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  const viewer = await requireAdmin();
  const params = await searchParams;

  const search = firstParam(params.q) ?? "";
  const roleParam = firstParam(params.role) ?? "";
  const role = ["attendee", "organiser", "admin"].includes(roleParam) ? (roleParam as UserRole) : null;
  const status = STATUS_OPTIONS.some((option) => option.value === firstParam(params.status))
    ? (firstParam(params.status) as string)
    : "all";
  const page = Math.max(Number(firstParam(params.page) ?? 1) || 1, 1);

  const result = await adminListUsers({ search, role, status, page, pageSize: PAGE_SIZE });
  const pageCount = result ? Math.max(Math.ceil(result.total / PAGE_SIZE), 1) : 1;

  return (
    <>
      <div className="admin-head">
        <div>
          <h1>Users</h1>
          <p>{result ? `${formatNumber(result.total)} accounts match this view.` : "The user directory is unavailable."}</p>
        </div>
        <Link className="admin-btn" href="/admin/audit">
          Audit log
        </Link>
      </div>

      <form className="filters" method="get" action="/admin/users">
        <label>
          Search
          <input name="q" defaultValue={search} placeholder="Name or email" />
        </label>
        <label>
          Role
          <select name="role" defaultValue={roleParam}>
            <option value="">Any role</option>
            <option value="attendee">Attendee</option>
            <option value="organiser">Organiser</option>
            <option value="admin">Admin</option>
          </select>
        </label>
        <label>
          Status
          <select name="status" defaultValue={status}>
            {STATUS_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <div className="filters-actions">
          <button type="submit">Apply</button>
          <Link className="admin-btn" href="/admin/users">
            Reset
          </Link>
        </div>
      </form>

      {result === null ? (
        <Unavailable title="The user directory is unavailable" />
      ) : result.rows.length === 0 ? (
        <div className="admin-card">
          <p className="admin-note">No accounts match these filters.</p>
        </div>
      ) : (
        <>
          <div className="table-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Account</th>
                  <th>Role</th>
                  <th>Joined</th>
                  <th>Last sign-in</th>
                  <th>Events</th>
                  <th>Reports</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {result.rows.map((user) => {
                  const isSelf = user.id === viewer.id;
                  return (
                    <tr key={user.id}>
                      <td>
                        <Link href={`/admin/users/${user.id}`} className="tbl-title">
                          {user.fullName || "Oblee member"}
                          {isSelf ? " (you)" : ""}
                        </Link>
                        <span className="tbl-sub">{user.email}</span>
                        {!user.ageVerified ? <span className="tbl-sub">No date of birth</span> : null}
                      </td>
                      <td>
                        {user.isMaster ? (
                          <span className="pill">master admin</span>
                        ) : (
                          <UserRoleControl userId={user.id} role={user.role} isSelf={isSelf} />
                        )}
                      </td>
                      <td>{formatEventDate(user.createdAt)}</td>
                      <td>{user.lastSignInAt ? formatEventDate(user.lastSignInAt) : "Never"}</td>
                      <td className="admin-count">{formatNumber(user.eventCount)}</td>
                      <td className="admin-count">{formatNumber(user.reportsAgainst)}</td>
                      <td>
                        {user.isMaster ? (
                          <span className="pill ok">protected</span>
                        ) : user.suspendedAt ? (
                          <span className="pill danger">suspended</span>
                        ) : (
                          <span className="pill ok">active</span>
                        )}
                      </td>
                      <td>
                        <Link className="admin-btn" href={`/admin/users/${user.id}`}>
                          View
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <Pagination
            page={page}
            pageCount={pageCount}
            total={result.total}
            pageSize={PAGE_SIZE}
            basePath="/admin/users"
            params={{ q: search, role: roleParam, status }}
          />
        </>
      )}

      <p className="admin-note">
        Role changes go through <code>set_user_role</code>; suspension through <code>set_user_suspended</code>. Both
        refuse calls without an administrator session, refuse your own account, and refuse the master administrator.
        Every accepted change is written to the audit log.
      </p>
    </>
  );
}
