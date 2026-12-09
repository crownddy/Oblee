import { beforeEach, describe, expect, it, vi } from "vitest";
import { landingPathFor, resolveLoginDestination } from "@/lib/auth/landing";
import { optionalNextPath } from "@/lib/utils/request";

const state = vi.hoisted(() => ({
  user: null as { id: string; email: string } | null,
  profile: null as
    | { id: string; full_name: string | null; role: string; avatar_url: string | null; created_at: string }
    | null,
}));

const auth = vi.hoisted(() => ({ isAdmin: false, signInError: null as { message: string } | null }));

vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    const error = new Error(`NEXT_REDIRECT:${path}`) as Error & { digest: string };
    error.digest = `NEXT_REDIRECT;replace;${path};307`;
    throw error;
  },
}));

vi.mock("@/lib/supabase/config", () => ({ isSupabaseConfigured: true }));

vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: {
      getUser: async () => ({ data: { user: state.user }, error: null }),
      signInWithPassword: async () => ({ data: { user: {} }, error: auth.signInError }),
    },
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: state.profile, error: null }) }),
      }),
    }),
    rpc: async (name: string) => (name === "is_admin" ? { data: auth.isAdmin, error: null } : { data: null, error: null }),
  }),
}));

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

vi.mock("@/lib/services/age", () => ({
  getMyAgeStatus: async () => null,
  needsAgeVerification: () => false,
}));

function signIn(role: "admin" | "attendee" | null) {
  if (!role) {
    state.user = null;
    state.profile = null;
    return;
  }
  state.user = { id: "11111111-1111-4111-8111-111111111111", email: `${role}@oblee.test` };
  state.profile = {
    id: state.user.id,
    full_name: "Test Member",
    role,
    avatar_url: null,
    created_at: "2026-01-01T00:00:00.000Z",
  };
}

beforeEach(() => {
  vi.resetModules();
  signIn(null);
  auth.isAdmin = false;
  auth.signInError = null;
});

function loginForm(next = "") {
  const form = new FormData();
  form.set("email", "member@oblee.test");
  form.set("password", "correct-horse");
  form.set("next", next);
  return form;
}

describe("landingPathFor", () => {
  it("opens the dashboard for an administrator", () => {
    expect(landingPathFor(true)).toBe("/admin");
  });

  it("keeps the member profile for everyone else", () => {
    expect(landingPathFor(false)).toBe("/profile");
  });
});

describe("resolveLoginDestination", () => {
  it("opens the dashboard for the master administrator", () => {
    expect(resolveLoginDestination(null, true)).toBe("/admin");
  });

  it("opens the dashboard for an authorised administrator", () => {
    expect(resolveLoginDestination("", true)).toBe("/admin");
  });

  it("opens the normal homepage for an ordinary member", () => {
    expect(resolveLoginDestination(null, false)).toBe("/profile");
  });

  it("still returns an administrator to the page that asked", () => {
    expect(resolveLoginDestination("/saved", true)).toBe("/saved");
  });

  it("still returns a member to the page that asked", () => {
    expect(resolveLoginDestination("/events/abc", false)).toBe("/events/abc");
  });

  it("never bounces a dashboard request back to the member home", () => {
    expect(resolveLoginDestination("/admin", true)).toBe("/admin");
  });
});

describe("optionalNextPath", () => {
  it("reports no preference when the request named no destination", () => {
    expect(optionalNextPath("")).toBeNull();
    expect(optionalNextPath("   ")).toBeNull();
    expect(optionalNextPath(undefined)).toBeNull();
    expect(optionalNextPath(null)).toBeNull();
  });

  it("keeps a same-site path with its query", () => {
    expect(optionalNextPath("/events/abc?tab=about")).toBe("/events/abc?tab=about");
  });

  it("drops protocol-relative and absolute paths", () => {
    expect(optionalNextPath("//evil.test/admin")).toBeNull();
    expect(optionalNextPath("/\\evil.test")).toBeNull();
    expect(optionalNextPath("https://evil.test/admin")).toBeNull();
  });

  it("keeps a control character from turning into another origin", () => {
    // URL parsing strips the newline, so the value can only ever name a local path.
    expect(optionalNextPath("/admin\n/x")).toBe("/admin/x");
  });
});

describe("admin route guard", () => {
  it("asks a signed-out visitor to log in and returns them to /admin", async () => {
    const { requireAdmin } = await import("@/lib/auth/session");

    await expect(requireAdmin()).rejects.toMatchObject({
      digest: "NEXT_REDIRECT;replace;/login?next=%2Fadmin;307",
    });
  });

  it("sends an ordinary member away from /admin", async () => {
    signIn("attendee");
    const { requireAdmin } = await import("@/lib/auth/session");

    await expect(requireAdmin()).rejects.toMatchObject({
      digest: "NEXT_REDIRECT;replace;/profile?notice=admin-only;307",
    });
  });

  it("lets an administrator through, so a refresh stays on the dashboard", async () => {
    signIn("admin");
    const { requireAdmin } = await import("@/lib/auth/session");

    const viewer = await requireAdmin();
    expect(viewer.profile?.role).toBe("admin");
  });

  it("does not carry a previous account's admin access into the next session", async () => {
    signIn("admin");
    const first = await import("@/lib/auth/session");
    await expect(first.requireAdmin()).resolves.toMatchObject({ email: "admin@oblee.test" });

    vi.resetModules();
    signIn("attendee");
    const second = await import("@/lib/auth/session");

    await expect(second.requireAdmin()).rejects.toMatchObject({
      digest: "NEXT_REDIRECT;replace;/profile?notice=admin-only;307",
    });
  });

  it("asks a signed-out visitor to log in with the default member destination", async () => {
    const { requireUser } = await import("@/lib/auth/session");

    await expect(requireUser()).rejects.toMatchObject({
      digest: "NEXT_REDIRECT;replace;/login?next=%2Fprofile;307",
    });
  });
});

describe("isAdminSession", () => {
  it("takes the database's answer and fails closed", async () => {
    const { isAdminSession } = await import("@/lib/auth/session");
    const client = (result: { data: boolean | null; error: { message: string } | null }) =>
      ({ rpc: async () => result }) as never;

    await expect(isAdminSession(client({ data: true, error: null }))).resolves.toBe(true);
    await expect(isAdminSession(client({ data: false, error: null }))).resolves.toBe(false);
    await expect(isAdminSession(client({ data: null, error: { message: "missing" } }))).resolves.toBe(false);
  });
});

describe("loginAction destination", () => {
  it("sends an administrator to the dashboard", async () => {
    auth.isAdmin = true;
    const { loginAction } = await import("@/lib/actions/auth");

    await expect(loginAction({ status: "idle" }, loginForm())).rejects.toMatchObject({
      digest: "NEXT_REDIRECT;replace;/admin;307",
    });
  });

  it("sends an ordinary member to the profile", async () => {
    const { loginAction } = await import("@/lib/actions/auth");

    await expect(loginAction({ status: "idle" }, loginForm())).rejects.toMatchObject({
      digest: "NEXT_REDIRECT;replace;/profile;307",
    });
  });

  it("still honours an explicit destination for an administrator", async () => {
    auth.isAdmin = true;
    const { loginAction } = await import("@/lib/actions/auth");

    await expect(loginAction({ status: "idle" }, loginForm("/saved"))).rejects.toMatchObject({
      digest: "NEXT_REDIRECT;replace;/saved;307",
    });
  });

  it("reports a failed sign-in instead of redirecting", async () => {
    auth.signInError = { message: "Invalid login credentials" };
    const { loginAction } = await import("@/lib/actions/auth");

    const result = await loginAction({ status: "idle" }, loginForm());
    expect(result.status).toBe("error");
    expect(result.message).toBeTruthy();
  });
});
