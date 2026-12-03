import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { dispatchAndSendPush, NotificationDispatchError } from "@/lib/services/push.server";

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

export async function POST(request: Request) {
  const secret = (process.env.PUSH_DISPATCH_SECRET ?? "").trim();
  if (!secret) {
    return NextResponse.json(
      { error: "Notification dispatch is not configured.", code: "dispatch_secret_missing" },
      { status: 503 },
    );
  }
  if (!safeEqual(bearerToken(request), secret)) {
    return NextResponse.json({ error: "Unauthorized." }, { status: 401 });
  }

  try {
    const summary = await dispatchAndSendPush(200);
    return NextResponse.json({ ok: true, ...summary });
  } catch (error) {
    if (error instanceof NotificationDispatchError) {
      console.error("notification dispatch", { code: error.code, message: error.message });
      return NextResponse.json(
        { error: error.message, code: error.code },
        { status: error.code === "migrations_missing" ? 503 : 500 },
      );
    }
    console.error("notification dispatch", error);
    return NextResponse.json({ error: "Notification dispatch failed.", code: "dispatch_failed" }, { status: 500 });
  }
}
