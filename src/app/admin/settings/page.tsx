import { CATEGORIES } from "@/lib/constants";
import { isMasterAdmin } from "@/lib/services/admin-system";
import { getSiteUrl } from "@/lib/site-url.server";
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "@/lib/validation/password";
import { requireAdmin } from "@/lib/auth/session";
import { isSupabaseAdminConfigured } from "@/lib/supabase/admin.server";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export const dynamic = "force-dynamic";

function present(value: string | undefined): string {
  return value && value.trim() ? "Set" : "Not set";
}

export default async function AdminSettingsPage() {
  const [viewer, siteUrl, master] = await Promise.all([requireAdmin(), getSiteUrl(), isMasterAdmin()]);

  return (
    <>
      <div className="admin-head">
        <div>
          <h1>Settings</h1>
          <p>What Oblee currently enforces, and where each setting is changed.</p>
        </div>
      </div>

      <section className="admin-card">
        <header>
          <h2>Platform</h2>
          <small>Resolved per request</small>
        </header>
        <div className="detail-list">
          <div>
            <dt>Public origin</dt>
            <dd>{siteUrl}</dd>
          </div>
          <div>
            <dt>Signed in as</dt>
            <dd>
              {viewer.email} · {viewer.profile?.role ?? "no role"}
              {master ? " · master administrator" : ""}
            </dd>
          </div>
          <div>
            <dt>Supabase</dt>
            <dd>{isSupabaseConfigured ? "Configured" : "Not configured (preview mode)"}</dd>
          </div>
          <div>
            <dt>Service role</dt>
            <dd>{isSupabaseAdminConfigured ? "Set (server only)" : "Not set"}</dd>
          </div>
        </div>
      </section>

      <section className="admin-card">
        <header>
          <h2>Access rules</h2>
          <small>Enforced in the database and in Zod</small>
        </header>
        <div className="detail-list">
          <div>
            <dt>Minimum age</dt>
            <dd>18. Registration requires a date of birth; the database re-checks it.</dd>
          </div>
          <div>
            <dt>Publishing</dt>
            <dd>Organisers and administrators with a stored date of birth. Accounts without one are sent to /verify-age.</dd>
          </div>
          <div>
            <dt>Password</dt>
            <dd>
              {PASSWORD_MIN_LENGTH}–{PASSWORD_MAX_LENGTH} characters. Change it in{" "}
              <code>src/lib/validation/password.ts</code>.
            </dd>
          </div>
          <div>
            <dt>Master administrator</dt>
            <dd>
              The account whose verified email is configured in <code>0024_admin_dashboard.sql</code>. The database
              refuses to demote, suspend or delete it.
            </dd>
          </div>
        </div>
      </section>

      <section className="admin-card">
        <header>
          <h2>Categories</h2>
          <small>{CATEGORIES.length} values, fixed in the database enum</small>
        </header>
        <div>
          {CATEGORIES.map((category) => (
            <span className="admin-tag" key={category.value}>
              {category.label}
            </span>
          ))}
        </div>
        <p className="admin-note" style={{ marginTop: 10 }}>
          Categories are a Postgres enum. Adding one needs a migration, not a settings toggle, so the discovery query,
          the notification subscriptions and the database stay in step.
        </p>
      </section>

      <section className="admin-card">
        <header>
          <h2>Notifications</h2>
          <small>Environment variables, not editable here</small>
        </header>
        <div className="detail-list">
          <div>
            <dt>Dispatch secret</dt>
            <dd>{present(process.env.PUSH_DISPATCH_SECRET)}</dd>
          </div>
          <div>
            <dt>VAPID public key</dt>
            <dd>{present(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY)}</dd>
          </div>
          <div>
            <dt>VAPID private key</dt>
            <dd>{present(process.env.VAPID_PRIVATE_KEY)}</dd>
          </div>
          <div>
            <dt>VAPID subject</dt>
            <dd>{present(process.env.VAPID_SUBJECT)}</dd>
          </div>
        </div>
        <p className="admin-note" style={{ marginTop: 10 }}>
          These values are read from the deployment environment. Changing them needs a new deployment, and the public
          VAPID key is baked in at build time.
        </p>
      </section>

      <section className="admin-card">
        <header>
          <h2>Analytics and moderation</h2>
          <small>What the dashboard records</small>
        </header>
        <div className="detail-list">
          <div>
            <dt>Visitor salt</dt>
            <dd>
              {present(process.env.ANALYTICS_SALT)}. The visitor hash is built from the request and a daily rotating
              salt; no IP is stored.
            </dd>
          </div>
          <div>
            <dt>Retention</dt>
            <dd>120 days, pruned from the Analytics page or by a scheduled job.</dd>
          </div>
          <div>
            <dt>Suspension</dt>
            <dd>Blocks publishing, editing and saving. Existing content stays readable.</dd>
          </div>
          <div>
            <dt>Audit</dt>
            <dd>Written by the database functions. Not editable or deletable from the application.</dd>
          </div>
        </div>
      </section>
    </>
  );
}
