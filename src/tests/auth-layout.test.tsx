import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { AuthPanel } from "@/components/auth/AuthPanel";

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
