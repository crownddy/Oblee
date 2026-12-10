"use server";

import { revalidatePath } from "next/cache";
import { CONFIG_REQUIRED_MESSAGE, isSupabaseConfigured } from "@/lib/supabase/config";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/session";
import { profileNameSchema } from "@/lib/validation/auth";
import { formatLongDate } from "@/lib/utils/format";

export interface NameActionState {
  status: "idle" | "error" | "notice" | "blocked";
  message?: string;
  /** Set when the server refused the change because the 30-day window is open. */
  nextChangeLabel?: string;
}

interface RpcResult {
  status?: "updated" | "unchanged" | "blocked";
  next_change_at?: string | null;
}

/**
 * Names are written by update_my_name() only. The database owns the clock and the
 * 30-day rule, so this action validates the input and reports what the RPC
 * decided - it never decides eligibility itself.
 */
export async function updateNameAction(_previous: NameActionState, formData: FormData): Promise<NameActionState> {
  await requireUser("/profile");
  if (!isSupabaseConfigured) return { status: "error", message: CONFIG_REQUIRED_MESSAGE };

  const parsed = profileNameSchema.safeParse({ fullName: String(formData.get("fullName") ?? "") });
  if (!parsed.success) {
    return { status: "error", message: parsed.error.issues[0]?.message ?? "Enter your full name." };
  }

  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.rpc("update_my_name", { p_full_name: parsed.data.fullName });

  if (error) {
    console.error("update_my_name", error.message);
    return { status: "error", message: "We could not save your name. Try again." };
  }

  const result = (data ?? {}) as RpcResult;
  const nextLabel = result.next_change_at ? formatLongDate(result.next_change_at) : null;

  if (result.status === "updated") {
    revalidatePath("/", "layout");
    return {
      status: "notice",
      message: nextLabel
        ? `Your name is updated. You can change it again on ${nextLabel}.`
        : "Your name is updated.",
    };
  }

  if (result.status === "unchanged") {
    return { status: "notice", message: "That is already your name." };
  }

  if (result.status === "blocked") {
    return { status: "blocked", nextChangeLabel: nextLabel ?? undefined };
  }

  return { status: "error", message: "We could not save your name. Try again." };
}
