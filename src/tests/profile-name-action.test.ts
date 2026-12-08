import { beforeEach, describe, expect, it, vi } from "vitest";

const viewer = vi.hoisted(() => ({ id: "u1", email: "ada@oblee.test", profile: null }));
vi.mock("@/lib/auth/session", () => ({ requireUser: vi.fn(async () => viewer) }));

const config = vi.hoisted(() => ({ configured: true }));
vi.mock("@/lib/supabase/config", () => ({
  get isSupabaseConfigured() {
    return config.configured;
  },
  CONFIG_REQUIRED_MESSAGE: "Connect Supabase to go live.",
}));

const client = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: vi.fn(async () => client) }));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const { revalidatePath } = await import("next/cache");
const { updateNameAction } = await import("@/lib/actions/profile");

const form = (name: string) => {
  const data = new FormData();
  data.set("fullName", name);
  return data;
};

const idle = { status: "idle" as const };

beforeEach(() => {
  config.configured = true;
  client.rpc.mockReset();
  vi.mocked(revalidatePath).mockClear();
});

describe("updateNameAction", () => {
  it("sends the trimmed name to the RPC and reports the next allowed date", async () => {
    client.rpc.mockResolvedValue({
      data: { status: "updated", next_change_at: "2027-01-07T10:00:00+00:00" },
      error: null,
    });

    const state = await updateNameAction(idle, form("  Ada Obi  "));

    expect(client.rpc).toHaveBeenCalledWith("update_my_name", { p_full_name: "Ada Obi" });
    expect(state.status).toBe("notice");
    expect(state.message).toBe("Your name is updated. You can change it again on 7 January 2027.");
    expect(revalidatePath).toHaveBeenCalledWith("/", "layout");
  });

  it("refreshes every screen so the new name shows immediately", async () => {
    client.rpc.mockResolvedValue({ data: { status: "updated", next_change_at: null }, error: null });

    await updateNameAction(idle, form("Ada Obi"));

    expect(revalidatePath).toHaveBeenCalledTimes(1);
  });

  it("does not treat the name already on record as a change", async () => {
    client.rpc.mockResolvedValue({ data: { status: "unchanged", next_change_at: null }, error: null });

    const state = await updateNameAction(idle, form("Ada Obi"));

    expect(state).toEqual({ status: "notice", message: "That is already your name." });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("reports the block the database decided on", async () => {
    client.rpc.mockResolvedValue({
      data: { status: "blocked", next_change_at: "2027-01-07T10:00:00+00:00" },
      error: null,
    });

    const state = await updateNameAction(idle, form("Ada New"));

    expect(state).toEqual({ status: "blocked", nextChangeLabel: "7 January 2027" });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("rejects an empty name before it reaches the database", async () => {
    const state = await updateNameAction(idle, form("   "));

    expect(state).toEqual({ status: "error", message: "Enter your full name." });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("rejects a name over 80 characters", async () => {
    const state = await updateNameAction(idle, form("a".repeat(81)));

    expect(state).toEqual({ status: "error", message: "That name is too long." });
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it("does not report success when the RPC fails", async () => {
    client.rpc.mockResolvedValue({ data: null, error: { message: "permission denied" } });

    const state = await updateNameAction(idle, form("Ada Obi"));

    expect(state).toEqual({ status: "error", message: "We could not save your name. Try again." });
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("refuses to pretend in preview mode", async () => {
    config.configured = false;

    const state = await updateNameAction(idle, form("Ada Obi"));

    expect(state).toEqual({ status: "error", message: "Connect Supabase to go live." });
    expect(client.rpc).not.toHaveBeenCalled();
  });
});
