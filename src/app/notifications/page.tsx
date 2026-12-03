import { SiteHeader } from "@/components/layout/SiteHeader";
import { NotificationList } from "@/components/notifications/NotificationList";
import { requireUser } from "@/lib/auth/session";
import { PRIVATE_ROBOTS } from "@/lib/seo";
import {
  countUnreadNotifications,
  getNotificationPreferences,
  listNotifications,
} from "@/lib/services/notifications";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Notifications",
  robots: PRIVATE_ROBOTS,
};

export default async function NotificationsPage() {
  const viewer = await requireUser("/notifications");
  const [notifications, unread, preferences] = await Promise.all([
    listNotifications(viewer),
    countUnreadNotifications(viewer),
    getNotificationPreferences(viewer),
  ]);

  return (
    <div className="page">
      <SiteHeader signedIn displayName={viewer.profile?.fullName} />
      <div className="body">
        <div className="pad">
          <div className="sec" style={{ marginTop: 0 }}>
            <h3>Notifications</h3>
            <span className="muted" style={{ fontSize: 12 }}>
              {unread > 0 ? `${unread} unread` : "All caught up"}
            </span>
          </div>

          <NotificationList initial={notifications} timezone={preferences.timezone} />
        </div>
      </div>
    </div>
  );
}
