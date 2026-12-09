import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { SUPABASE_ANON_KEY, SUPABASE_URL, isSupabaseConfigured } from "@/lib/supabase/config";
import { clientIpFrom, deviceFromUserAgent, normalisePath, referrerHost } from "@/lib/analytics/visitor";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const MAX_BODY_BYTES = 2048;

/**
 * Records one page view. Nothing personal is stored: the visitor is a daily
 * salted hash, and the referrer is reduced to its host. Every failure answers
 * 204 so a blocked or malformed beacon never affects the page.
 */
export async function POST(request: Request) {
  if (!isSupabaseConfigured) return new NextResponse(null, { status: 204 });

  // Without a private salt the visitor hash is reversible for anyone holding
  // the table, so a missing salt records nothing. /admin/system says so.
  const salt = (process.env.ANALYTICS_SALT ?? "").trim();
  if (!salt) return new NextResponse(null, { status: 204 });

  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) return new NextResponse(null, { status: 204 });

    const body = JSON.parse(raw) as { path?: unknown; referrer?: unknown };
    const path = normalisePath(body.path);
    if (!path) return new NextResponse(null, { status: 204 });

    const userAgent = request.headers.get("user-agent") ?? "";
    const day = new Date().toISOString().slice(0, 10);
    const visitorHash = createHash("sha256")
      .update(`${day}|${salt}|${clientIpFrom(request.headers)}|${userAgent}`)
      .digest("hex")
      .slice(0, 32);

    const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });

    await supabase.rpc("record_page_view", {
      p_path: path,
      p_device: deviceFromUserAgent(userAgent),
      p_referrer_host: referrerHost(body.referrer),
      p_visitor_hash: visitorHash,
    });
  } catch {
    // A dropped page view is never worth an error on the page.
  }

  return new NextResponse(null, { status: 204 });
}
