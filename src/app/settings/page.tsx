import Link from "next/link";
import { PRIVATE_ROBOTS } from "@/lib/seo";
import pkg from "../../../package.json";
import { SiteHeader } from "@/components/layout/SiteHeader";
import { NotificationSettings } from "@/components/notifications/NotificationSettings";
import { AppearanceSection } from "@/components/settings/AppearanceSection";
import { Icon } from "@/components/ui/Icon";
import { logoutAction } from "@/lib/actions/auth";
import { getViewer } from "@/lib/auth/session";
import { getNotificationPreferences } from "@/lib/services/notifications";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Settings",
  robots: PRIVATE_ROBOTS,
};

export default async function SettingsPage() {
  const viewer = await getViewer();

  return (
    <div className="page">
      <SiteHeader signedIn={Boolean(viewer)} displayName={viewer?.profile?.fullName} />
      <div className="body">
        <div className="pad">
          <div className="sec" style={{ marginTop: 0 }}>
            <h3>Settings</h3>
          </div>

          <AppearanceSection />

          <div className="sec">
            <h3>Notifications</h3>
          </div>
          {viewer ? (
            <NotificationSettings initial={await getNotificationPreferences(viewer)} />
          ) : (
            <div className="card" style={{ marginTop: 0 }}>
              <p className="muted" style={{ fontSize: 12.5, margin: 0 }}>
                Sign in to choose which events alert you and when Oblee reminds you.
              </p>
              <Link className="btn full" href="/login?next=/settings" style={{ marginTop: 10 }}>
                Sign in
              </Link>
            </div>
          )}

          <div className="sec">
            <h3>Privacy &amp; safety</h3>
          </div>
          <Link className="opt" href="/privacy" style={{ marginTop: 0 }}>
            <span>
              <b>Privacy policy</b>
              <small>What Oblee stores, and what we never ask for</small>
            </span>
            <Icon name="chevr" size={16} style={{ marginLeft: "auto" }} />
          </Link>

          <div className="sec">
            <h3>Terms of service</h3>
          </div>
          <Link className="opt" href="/terms" style={{ marginTop: 0 }}>
            <span>
              <b>Terms of service</b>
              <small>How Oblee works for attendees and organisers</small>
            </span>
            <Icon name="chevr" size={16} style={{ marginLeft: "auto" }} />
          </Link>

          <div className="sec">
            <h3>About Oblee</h3>
          </div>
          <div className="card" style={{ marginTop: 0 }}>
            <b style={{ fontSize: 14 }}>Find the party you love.</b>
            <p className="muted" style={{ fontSize: 12.5, margin: "4px 0 0" }}>
              Oblee is an African event and party discovery platform. Attendees find events, save favourites and see
              where to enjoy them. Organisers publish and manage their own events.
            </p>
            <Link className="link" href="/about" style={{ display: "inline-block", marginTop: 8, fontSize: 12.5 }}>
              More about Oblee and our official accounts
            </Link>
          </div>

          <div className="sec">
            <h3>App version</h3>
          </div>
          <div
            className="card"
            style={{ marginTop: 0, display: "flex", alignItems: "center", justifyContent: "space-between" }}
          >
            <b style={{ fontSize: 14 }}>Oblee for web</b>
            <span className="badge">v{pkg.version}</span>
          </div>

          {viewer ? (
            <div className="logoutwrap">
              <form action={logoutAction}>
                <button type="submit" className="logout">
                  <Icon name="logout" size={20} />
                  Log out
                </button>
              </form>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
