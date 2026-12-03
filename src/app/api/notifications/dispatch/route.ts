import { timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { dispatchAndSendPush } from "@/lib/services/push.server";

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
      { error: "Notification dispatch is not configured." },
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
    console.error("notification dispatch", error);
    return NextResponse.json({ error: "Notification dispatch failed." }, { status: 500 });
  }
}
