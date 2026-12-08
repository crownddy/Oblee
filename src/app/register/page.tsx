import Link from "next/link";
import { PRIVATE_ROBOTS } from "@/lib/seo";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/ui/PageHeader";
import { ConfigNotice } from "@/components/ui/ConfigNotice";
import { AuthPanel } from "@/components/auth/AuthPanel";
import { RegisterForm } from "@/components/auth/AuthForms";
import { getViewer } from "@/lib/auth/session";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { safeNextPath } from "@/lib/utils/request";
import { firstParam, type SearchParamsRecord } from "@/lib/utils/searchParams";

export const dynamic = "force-dynamic";
export const metadata = {
  title: "Create account",
  robots: PRIVATE_ROBOTS,
};

export default async function RegisterPage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  const params = await searchParams;
  const next = safeNextPath(firstParam(params.next));
  const viewer = await getViewer();
  if (viewer) redirect(next);

  const loginHref = next === "/profile" ? "/login" : `/login?next=${encodeURIComponent(next)}`;

  return (
    <div className="page">
      <PageHeader title="Create account" backHref="/" />
      <div className="body au auth-screen">
        <AuthPanel>
          <div className="seg">
            <Link href={loginHref}>Log in</Link>
            <Link href="/register" className="on" aria-current="page">
              Register
            </Link>
          </div>
          <div style={{ marginTop: 18 }}>
            {isSupabaseConfigured ? null : (
              <ConfigNotice
                compact
                title="Preview mode"
                intro="Supabase is not connected yet, so this form cannot sign you in. Add the environment variables below to turn on real authentication."
              />
            )}
            <RegisterForm next={next} />
          </div>
        </AuthPanel>
      </div>
    </div>
  );
}
