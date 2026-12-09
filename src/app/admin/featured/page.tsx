import Link from "next/link";
import { FeatureEventForm, FeatureToggle } from "@/components/admin/AdminControls";
import { FeaturedPrototype } from "@/components/admin/FeaturedPrototype";
import { formatNumber } from "@/components/admin/Primitives";
import { requireAdmin } from "@/lib/auth/session";
import { adminListFeatured, adminListPublishedForFeature } from "@/lib/services/admin";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { formatEventDate } from "@/lib/utils/format";

export const dynamic = "force-dynamic";

export default async function AdminFeaturedPage() {
  await requireAdmin();
  const [featured, published] = await Promise.all([adminListFeatured(), adminListPublishedForFeature()]);
  const featuredIds = new Set(featured.map((item) => item.eventId));
  const options = published.filter((event) => !featuredIds.has(event.id));

  return (
    <>
      <div className="admin-head">
        <div>
          <h1>Featured</h1>
          <p>
            {isSupabaseConfigured
              ? `${formatNumber(featured.length)} events sit on the home carousel.`
              : "Preview mode has no featured placement."}
          </p>
        </div>
        <Link className="admin-btn" href="/admin/events">
          Browse events
        </Link>
      </div>

      <FeaturedPrototype candidates={published} />

      <section className="admin-card">
        <header>
          <h2>Live placement</h2>
          <small>Saved in the featured_events table</small>
        </header>

        {featured.length === 0 ? (
          <p className="admin-note">Nothing is featured yet.</p>
        ) : (
          <div className="table-wrap" style={{ marginBottom: 14 }}>
            <table className="tbl">
              <thead>
                <tr>
                  <th>Event</th>
                  <th>Rank</th>
                  <th>Starts</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {featured.map((item) => (
                  <tr key={item.eventId}>
                    <td>
                      <Link href={`/admin/events/${item.eventId}`} className="tbl-title">
                        {item.title}
                      </Link>
                    </td>
                    <td className="admin-count">{item.rank}</td>
                    <td>{item.startsAt ? formatEventDate(item.startsAt) : "—"}</td>
                    <td>{item.status}</td>
                    <td>
                      <FeatureToggle eventId={item.eventId} featured />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <FeatureEventForm options={options} />

        <p className="admin-note" style={{ marginTop: 12 }}>
          Featured placement lives in its own table. Organisers cannot write to it: the only write path is the
          administrator-only <code>set_event_featured</code> function, and every change is recorded in the audit log.
        </p>
      </section>
    </>
  );
}
