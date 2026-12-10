import { beforeEach, describe, expect, it, vi } from "vitest";

const requestState = vi.hoisted(() => ({ headers: new Map<string, string>() }));
const sent = vi.hoisted(() => ({
  signUp: [] as Array<{ emailRedirectTo?: string; metadata?: unknown }>,
  reset: [] as Array<{ email: string; redirectTo?: string }>,
  resend: [] as Array<{ email: string; emailRedirectTo?: string }>,
}));

vi.mock("next/headers", () => ({
  headers: async () => ({
    get: (name: string) => requestState.headers.get(name.toLowerCase()) ?? null,
  }),
  cookies: async () => ({ getAll: () => [], set: () => {} }),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));
vi.mock("@/lib/supabase/config", () => ({ isSupabaseConfigured: true }));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: {
      signUp: async (input: { email: string; options?: { emailRedirectTo?: string; data?: unknown } }) => {
        sent.signUp.push({ emailRedirectTo: input.options?.emailRedirectTo, metadata: input.options?.data });
        return { data: { user: { identities: [{}] }, session: null }, error: null };
      },
      resetPasswordForEmail: async (email: string, options?: { redirectTo?: string }) => {
        sent.reset.push({ email, redirectTo: options?.redirectTo });
        return { error: null };
      },
      resend: async (input: { email: string; options?: { emailRedirectTo?: string } }) => {
        sent.resend.push({ email: input.email, emailRedirectTo: input.options?.emailRedirectTo });
        return { error: null };
      },
    },
  }),
}));

const { registerAction, forgotPasswordAction, resendVerificationAction } = await import("@/lib/actions/auth");

const OFFICIAL = "https://www.oblee.online";
const LEGACY = "https://oblee-liart.vercel.app";
const PREVIEW = "https://oblee-git-x-crownddy.vercel.app";

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.append(key, value);
  return data;
}

const signup = (next?: string) =>
  form({
    fullName: "Ada Obi",
    email: "ada@oblee.test",
    password: "correct-horse-battery",
    confirmPassword: "correct-horse-battery",
    dateOfBirth: "1990-01-01",
    role: "attendee",
    ...(next ? { next } : {}),
  });

/** The actions end in a redirect, which throws by design. */
async function run(action: () => Promise<unknown>): Promise<void> {
  try {
    await action();
  } catch {
    // redirect
  }
}

function serveFrom(origin: string): void {
  requestState.headers.clear();
  requestState.headers.set("origin", origin);
}

beforeEach(() => {
  sent.signUp = [];
  sent.reset = [];
  sent.resend = [];
  serveFrom(OFFICIAL);
});

describe("auth email links", () => {
  it("builds a sign-up confirmation link on the official domain", async () => {
    requestState.headers.set("origin", LEGACY);
    await run(() => registerAction({ status: "idle" }, signup("/saved")));

    expect(sent.signUp).toHaveLength(1);
    expect(sent.signUp[0]?.emailRedirectTo).toBe(`${OFFICIAL}/auth/callback?next=%2Fsaved`);
  });

  it("keeps the callback on the official domain even from a stale env value", async () => {
    requestState.headers.clear();
    vi.stubEnv("NEXT_PUBLIC_SITE_URL", LEGACY);
    vi.stubEnv("VERCEL_PROJECT_PRODUCTION_URL", "");
    vi.stubEnv("VERCEL_URL", "");
    await run(() => registerAction({ status: "idle" }, signup()));

    expect(sent.signUp[0]?.emailRedirectTo).toBe(`${OFFICIAL}/auth/callback?next=%2Fprofile`);
    vi.unstubAllEnvs();
  });

  it("sends password recovery through the official callback to /reset-password", async () => {
    requestState.headers.set("origin", LEGACY);
    await forgotPasswordAction({ status: "idle" }, form({ email: "ada@oblee.test" }));

    expect(sent.reset).toHaveLength(1);
    expect(sent.reset[0]?.redirectTo).toBe(`${OFFICIAL}/auth/callback?next=%2Freset-password`);
  });

  it("re-sends the verification email with an official callback", async () => {
    requestState.headers.set("origin", LEGACY);
    await resendVerificationAction({ status: "idle" }, form({ email: "ada@oblee.test" }));

    expect(sent.resend[0]?.emailRedirectTo).toBe(`${OFFICIAL}/auth/callback?next=%2Fprofile`);
  });

  it("keeps preview deployments on their own origin", async () => {
    serveFrom(PREVIEW);
    await run(() => registerAction({ status: "idle" }, signup()));

    expect(sent.signUp[0]?.emailRedirectTo).toBe(`${PREVIEW}/auth/callback?next=%2Fprofile`);
  });

  it("keeps local development on localhost", async () => {
    serveFrom("http://localhost:3000");
    await run(() => registerAction({ status: "idle" }, signup()));

    expect(sent.signUp[0]?.emailRedirectTo).toBe("http://localhost:3000/auth/callback?next=%2Fprofile");
  });
});

describe("callback destination safety", () => {
  it("never forwards an off-site next, only the fallback", async () => {
    for (const hostile of ["//evil.example", "/\\evil.example", "https://evil.example", "javascript:alert(1)"]) {
      sent.signUp = [];
      await run(() => registerAction({ status: "idle" }, signup(hostile)));
      expect(sent.signUp[0]?.emailRedirectTo).toBe(`${OFFICIAL}/auth/callback?next=%2Fprofile`);
    }
  });

  it("keeps an in-app next intact", async () => {
    await run(() => registerAction({ status: "idle" }, signup("/events/5f0f0f0f-0000-4000-8000-000000000001")));
    expect(sent.signUp[0]?.emailRedirectTo).toBe(
      `${OFFICIAL}/auth/callback?next=%2Fevents%2F5f0f0f0f-0000-4000-8000-000000000001`,
    );
  });
});
