import { readFileSync } from "node:fs";
import path from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FlyerPreview } from "@/components/events/FlyerPreview";

const SRC = "https://cdn.example.com/storage/v1/object/sign/event-images/flyer.jpg?token=abc";
const ALT = "Detty Rave";

let app: HTMLDivElement;
let scroller: HTMLDivElement;

beforeEach(() => {
  app = document.createElement("div");
  app.id = "app";
  const page = document.createElement("div");
  page.className = "page";
  scroller = document.createElement("div");
  scroller.className = "body";
  page.appendChild(scroller);
  app.appendChild(page);
  document.body.appendChild(app);
});

afterEach(() => {
  cleanup();
  app.remove();
  document.body.style.overflow = "";
});

function renderFlyer(props: { src?: string | null; alt?: string } = {}) {
  return render(<FlyerPreview src={SRC} alt={ALT} {...props} />, { container: scroller });
}

function openPreview() {
  fireEvent.click(screen.getByRole("button", { name: "View flyer full screen" }));
}

describe("flyer trigger", () => {
  it("renders nothing when the event has no uploaded image", () => {
    const { container } = render(<FlyerPreview src={null} alt={ALT} />, { container: scroller });
    expect(container.querySelector("button")).toBeNull();
    expect(screen.queryByRole("button", { name: "View flyer full screen" })).toBeNull();
  });

  it("is a real button that announces the dialog it opens", () => {
    renderFlyer();
    const trigger = screen.getByRole("button", { name: "View flyer full screen" });
    expect(trigger.getAttribute("type")).toBe("button");
    expect(trigger.getAttribute("aria-haspopup")).toBe("dialog");
  });
});

describe("full-screen preview", () => {
  it("shows the event's own image, uncropped, inside the app frame", () => {
    renderFlyer();
    openPreview();

    const dialog = screen.getByRole("dialog", { name: `${ALT} flyer` });
    const image = screen.getByRole("img", { name: ALT });

    expect(image.getAttribute("src")).toBe(SRC);
    expect(dialog.contains(image)).toBe(true);
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(app.contains(dialog)).toBe(true);
  });

  it("closes with the X button and returns focus to the flyer", () => {
    renderFlyer();
    const trigger = screen.getByRole("button", { name: "View flyer full screen" });
    openPreview();

    fireEvent.click(screen.getByRole("button", { name: "Close flyer preview" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("closes with Escape and keeps Tab on the close button", () => {
    renderFlyer();
    openPreview();

    const closeButton = screen.getByRole("button", { name: "Close flyer preview" });
    expect(document.activeElement).toBe(closeButton);

    fireEvent.keyDown(document, { key: "Tab" });
    expect(document.activeElement).toBe(closeButton);

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("closes on a backdrop tap but stays open when the flyer itself is tapped", () => {
    renderFlyer();
    openPreview();

    fireEvent.click(screen.getByRole("img", { name: ALT }));
    expect(screen.getByRole("dialog")).toBeTruthy();

    fireEvent.click(screen.getByRole("dialog"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("does not let the close button reach handlers around the page", () => {
    const surrounding = vi.fn();
    render(
      <div onClick={surrounding}>
        <FlyerPreview src={SRC} alt={ALT} />
      </div>,
      { container: scroller },
    );
    openPreview();
    surrounding.mockClear();

    fireEvent.click(screen.getByRole("button", { name: "Close flyer preview" }));
    expect(surrounding).not.toHaveBeenCalled();

    // The portal still bubbles through the React tree, so the same spy proves
    // the contrast: a tap on the image does reach its parent.
    openPreview();
    surrounding.mockClear();
    fireEvent.click(screen.getByRole("img", { name: ALT }));
    expect(surrounding).toHaveBeenCalledTimes(1);
  });
});

describe("scroll lock", () => {
  it("freezes the page scroller and restores the reading position", () => {
    const writes: number[] = [];
    Object.defineProperty(scroller, "scrollTop", {
      configurable: true,
      get: () => 240,
      set: (value: number) => writes.push(value),
    });

    renderFlyer();
    openPreview();

    expect(scroller.style.overflow).toBe("hidden");
    expect(document.body.style.overflow).toBe("hidden");

    fireEvent.click(screen.getByRole("button", { name: "Close flyer preview" }));

    expect(scroller.style.overflow).toBe("");
    expect(document.body.style.overflow).toBe("");
    expect(writes).toContain(240);
  });
});

describe("event details page wiring", () => {
  it("hands the hero's own image to the preview", () => {
    const page = readFileSync(path.join(process.cwd(), "src/app/events/[id]/page.tsx"), "utf8");
    expect(page).toContain("<FlyerPreview src={event.heroImageUrl} alt={event.title} />");
  });
});
