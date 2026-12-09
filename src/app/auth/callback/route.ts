import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { optionalNextPath } from "@/lib/utils/request";
import { resolveLoginDestination } from "@/lib/auth/landing";
import { isAdminSession } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const tokenHash = url.searchParams.get("token_hash");
  const type = url.searchParams.get("type");
  const requested = optionalNextPath(url.searchParams.get("next"));

  if (!isSupabaseConfigured) {
    return NextResponse.redirect(new URL("/login", url.origin));
  }

  const supabase = await createSupabaseServerClient();

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      const destination = resolveLoginDestination(requested, await isAdminSession(supabase));
      return NextResponse.redirect(new URL(destination, url.origin));
    }
  }

  if (tokenHash && type) {
    const otpType = type === "recovery" || type === "invite" || type === "email_change" ? type : "email";
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: otpType });
    if (!error) {
      const destination =
        type === "recovery"
          ? "/reset-password"
          : resolveLoginDestination(requested, await isAdminSession(supabase));
      return NextResponse.redirect(new URL(destination, url.origin));
    }
  }

  return NextResponse.redirect(new URL("/login?error=link", url.origin));
}
