import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { getViewer } from "@/lib/auth/session";
import { runNotificationDiagnostics } from "@/lib/notifications/diagnostics";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function safeEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

function bearerToken(request: Request): string {
  const header = request.headers.get("authorization") ?? "";
  return header.startsWith("Bearer ") ? header.slice(7).trim() : "";
}

/**
 * Read-only delivery health for operators. Access is either the scheduler
 * secret (so the workflow can report) or an administrator session. The payload
 * is aggregate: it never contains a user id, push endpoint, key or body.
 */
export async function GET(request: Request) {
  const secret = (process.env.PUSH_DISPATCH_SECRET ?? "").trim();
  const token = bearerToken(request);

  let authorised = Boolean(secret) && safeEqual(token, secret);
  if (!authorised) {
    const viewer = await getViewer();
    authorised = viewer?.profile?.role === "admin";
  }
  if (!authorised) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  const report = await runNotificationDiagnostics();
  return NextResponse.json(report, {
    headers: { "cache-control": "no-store" },
  });
}
