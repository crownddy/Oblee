import { AdminNav } from "@/components/admin/AdminNav";
import { PageHeader } from "@/components/ui/PageHeader";
import { requireAdmin } from "@/lib/auth/session";
import { PRIVATE_ROBOTS } from "@/lib/seo";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Administration",
  robots: PRIVATE_ROBOTS,
};

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const viewer = await requireAdmin();

  return (
    <div className="page admin">
      <PageHeader title="Oblee Admin" backHref="/profile" />
      <div className="body">
        <div className="admin-shell">
          <AdminNav />
          <div className="admin-main">
            {children}
            <p className="admin-note" style={{ marginTop: 8 }}>
              Signed in as {viewer.email}. Every administrator action is authorised in Postgres, so the browser cannot
              grant itself access.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
