import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { AdminNav } from "@/components/admin/AdminNav";

const route = vi.hoisted(() => ({ pathname: "/admin" }));

vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  usePathname: () => route.pathname,
}));

afterEach(cleanup);

function links(container: HTMLElement) {
  return Array.from(container.querySelectorAll("a"));
}

describe("admin navigation", () => {
  it("puts Visit app first and points it at the member home", () => {
    route.pathname = "/admin";
    const { container } = render(<AdminNav />);

    const [first] = links(container);
    expect(first?.getAttribute("href")).toBe("/");
    expect(first?.textContent?.trim()).toBe("Visit app");
    expect(first?.getAttribute("aria-current")).toBeNull();
  });

  it("keeps every dashboard section and marks only the current one", () => {
    route.pathname = "/admin/users";
    const { container } = render(<AdminNav />);

    expect(links(container).map((link) => [link.getAttribute("href"), link.textContent?.trim()])).toEqual([
      ["/", "Visit app"],
      ["/admin", "Overview"],
      ["/admin/users", "Users"],
      ["/admin/events", "Events"],
      ["/admin/reports", "Reports"],
      ["/admin/featured", "Featured"],
      ["/admin/notifications", "Notifications"],
      ["/admin/analytics", "Analytics"],
      ["/admin/system", "System"],
      ["/admin/audit", "Audit"],
      ["/admin/settings", "Settings"],
    ]);

    const current = links(container).filter((link) => link.getAttribute("aria-current") === "page");
    expect(current).toHaveLength(1);
    expect(current[0]?.textContent?.trim()).toBe("Users");
  });

  it("leaves for the app without a logout control", () => {
    const { container } = render(<AdminNav />);

    expect(container.querySelector("form")).toBeNull();
    expect(container.querySelector("button")).toBeNull();
  });
});
