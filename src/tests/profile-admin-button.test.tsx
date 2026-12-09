import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

type Profile = { id: string; fullName: string | null; role: string; avatarUrl: string | null; createdAt: string };

const state = vi.hoisted(() => ({
  viewer: null as null | { id: string; email: string; profile: Profile | null },
  isAdmin: false,
}));

vi.mock("@/lib/auth/session", () => ({
  requireUser: vi.fn(async () => state.viewer),
  getAdminStatus: vi.fn(async () => state.isAdmin),
}));

vi.mock("@/lib/services/events", () => ({ listEventsForOrganiser: async () => [] }));
vi.mock("@/lib/services/age", () => ({
  getMyAgeStatus: async () => null,
  needsAgeVerification: () => false,
}));
vi.mock("@/components/layout/SiteHeader", () => ({ SiteHeader: () => null }));
vi.mock("@/components/profile/PromoteButton", () => ({ PromoteButton: () => null }));

const { default: ProfilePage } = await import("@/app/(main)/profile/page");
const { getAdminStatus } = await import("@/lib/auth/session");

const renderProfile = async () => render(await ProfilePage({ searchParams: Promise.resolve({}) }));
const adminButton = () => screen.queryByRole("link", { name: /admin dashboard/i });

function member(role: string, email = `${role}@oblee.test`): { id: string; email: string; profile: Profile } {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    email,
    profile: {
      id: "11111111-1111-4111-8111-111111111111",
      fullName: "Test Member",
      role,
      avatarUrl: null,
      createdAt: "2026-01-01T00:00:00.000Z",
    },
  };
}

beforeEach(() => {
  state.viewer = null;
  state.isAdmin = false;
  vi.clearAllMocks();
});

afterEach(cleanup);

describe("profile admin dashboard button", () => {
  it("shows it to the master administrator whose profile role is attendee", async () => {
    state.viewer = member("attendee", "owner@oblee.test");
    state.isAdmin = true;
    await renderProfile();

    expect(adminButton()).toHaveAttribute("href", "/admin");
  });

  it("shows it to the master administrator with no profile row", async () => {
    state.viewer = { id: "11111111-1111-4111-8111-111111111111", email: "owner@oblee.test", profile: null };
    state.isAdmin = true;
    await renderProfile();

    expect(adminButton()).toHaveAttribute("href", "/admin");
  });

  it("shows it to an ordinary administrator", async () => {
    state.viewer = member("admin");
    state.isAdmin = true;
    await renderProfile();

    expect(adminButton()).toHaveAttribute("href", "/admin");
  });

  it("hides it from a normal member", async () => {
    state.viewer = member("attendee");
    await renderProfile();

    expect(adminButton()).toBeNull();
  });

  it("hides it when the database says no, even if the role column says admin", async () => {
    state.viewer = member("admin");
    state.isAdmin = false;
    await renderProfile();

    expect(adminButton()).toBeNull();
  });

  it("asks the database once per render", async () => {
    state.viewer = member("admin");
    state.isAdmin = true;
    await renderProfile();

    expect(getAdminStatus).toHaveBeenCalledTimes(1);
  });
});
