import { SiteHeader } from "@/components/layout/SiteHeader";

export default function NotificationsLoading() {
  return (
    <div className="page">
      <SiteHeader signedIn={false} />
      <div className="body">
        <div className="pad">
          {[0, 1, 2, 3].map((row) => (
            <div className="skr" key={row}>
              <i className="sk d" />
              <i className="sk p" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
