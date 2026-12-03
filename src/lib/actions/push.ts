"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { requireUser } from "@/lib/auth/session";
import { isAllowedPushEndpoint } from "@/lib/push/endpoint";
import { CONFIG_REQUIRED_MESSAGE, isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export type PushActionResult = { ok: true; message: string } | { ok: false; error: string };

const pushSubscriptionSchema = z.object({
  endpoint: z
    .string()
    .url("The browser returned an invalid push endpoint.")
    .max(2048)
    .refine((value) => value.startsWith("https://"), "Push endpoints must use HTTPS.")
    .refine(isAllowedPushEndpoint, "This browser's push service is not supported."),
  keys: z.object({
    p256dh: z.string().min(10).max(255),
    auth: z.string().min(10).max(255),
  }),
});

export async function savePushSubscriptionAction(input: unknown): Promise<PushActionResult> {
  await requireUser("/settings");
  if (!isSupabaseConfigured) return { ok: false, error: CONFIG_REQUIRED_MESSAGE };

  const { isPushConfigured } = await import("@/lib/services/push.server");
  if (!isPushConfigured) {
    return { ok: false, error: "Background browser alerts are not configured on this deployment." };
  }

  const parsed = pushSubscriptionSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "This browser subscription is invalid." };
  }

  const userAgent = (await headers()).get("user-agent")?.slice(0, 300) ?? null;
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("save_push_subscription", {
    p_endpoint: parsed.data.endpoint,
    p_p256dh: parsed.data.keys.p256dh,
    p_auth: parsed.data.keys.auth,
    p_user_agent: userAgent,
  });

  if (error) {
    console.error("save_push_subscription", error.message);
    return { ok: false, error: "We could not save browser alerts for this device." };
  }
  return { ok: true, message: "Browser alerts are on for this device." };
}

export async function deletePushSubscriptionAction(endpoint: string): Promise<PushActionResult> {
  await requireUser("/settings");
  if (!isSupabaseConfigured) return { ok: false, error: CONFIG_REQUIRED_MESSAGE };

  const parsed = z.string().url().max(2048).safeParse(endpoint);
  if (!parsed.success) return { ok: false, error: "That browser subscription could not be found." };

  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("delete_push_subscription", { p_endpoint: parsed.data });
  if (error) {
    console.error("delete_push_subscription", error.message);
    return { ok: false, error: "We could not remove browser alerts for this device." };
  }
  return { ok: true, message: "Browser alerts are off for this device." };
}

export async function sendTestPushAction(): Promise<PushActionResult> {
  const viewer = await requireUser("/settings");
  if (!isSupabaseConfigured) return { ok: false, error: CONFIG_REQUIRED_MESSAGE };

  const { isPushConfigured, sendPushToUser } = await import("@/lib/services/push.server");
  if (!isPushConfigured) {
    return { ok: false, error: "Background browser alerts are not configured on this deployment." };
  }

  const result = await sendPushToUser(viewer.id, {
    title: "Oblee test notification",
    body: "Browser alerts are working. This is how a saved-event reminder will look.",
    tag: `oblee-test-${Date.now()}`,
    url: "/notifications",
    notificationId: `test-${Date.now()}`,
    eventId: null,
    test: true,
  });

  if (result.delivered > 0) {
    return { ok: true, message: "Test notification sent. It should appear outside Oblee." };
  }
  return { ok: false, error: result.error ?? "The test notification could not be delivered." };
}
