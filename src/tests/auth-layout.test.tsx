import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { AuthPanel } from "@/components/auth/AuthPanel";
import { LoginForm, RegisterForm } from "@/components/auth/AuthForms";

vi.mock("@/lib/actions/auth", () => ({
  loginAction: vi.fn(async () => ({ status: "idle" })),
  registerAction: vi.fn(async () => ({ status: "idle" })),
  logoutAction: vi.fn(async () => undefined),
  forgotPasswordAction: vi.fn(async () => ({ status: "idle" })),
  resetPasswordAction: vi.fn(async () => ({ status: "idle" })),
  resendVerificationAction: vi.fn(async () => ({ status: "idle" })),
}));

afterEach(() => {
  cleanup();
});

describe("auth panel", () => {
  it("puts the logo above the form and keeps its 2:1 intrinsic size", () => {
    render(
      <AuthPanel>
        <form aria-label="Log in form" />
      </AuthPanel>,
    );

    const logo = screen.getByRole("img", { name: /find the party you love/i });
    expect(logo).toHaveAttribute("src", "/brand/oblee-logo.png");
    expect(logo).toHaveAttribute("width", "1200");
    expect(logo).toHaveAttribute("height", "600");
    expect(logo.closest(".brand-logo")).toHaveClass("brand-logo--auth");

    const form = screen.getByRole("form", { name: "Log in form" });
    expect(logo.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe("auth form spacing", () => {
  it("gives the submit button its own gap instead of touching the last field", () => {
    render(<LoginForm next="/" />);
    expect(screen.getByRole("button", { name: "Log in" })).toHaveClass("auth-submit");
    cleanup();
    render(<RegisterForm next="/" />);
    expect(screen.getByRole("button", { name: "Create account" })).toHaveClass("auth-submit");
  });

  it("keeps the date-of-birth hint out of the date field", () => {
    render(<RegisterForm next="/" />);
    expect(screen.getByText(/aged 18 and over/i)).not.toHaveAttribute("style");
  });

  it("no longer explains session handling on the log in screen", () => {
    const page = readFileSync(path.join(process.cwd(), "src/app/login/page.tsx"), "utf8");
    expect(page).not.toMatch(/Sessions are handled by Supabase Auth/);
    expect(page).not.toMatch(/never stores your password/);
  });
});
